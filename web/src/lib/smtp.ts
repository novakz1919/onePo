// 极简 SMTP 客户端：workerd TCP sockets 直连。
// 465 → secureTransport "on"（隐式 TLS）；587 → "starttls"；其他 → 明文。
// 只做 AUTH LOGIN 认证；任何错误抛出（调用方按尽力而为处理，绝不阻塞主流程）。
// 注：Next webpack 不识别 cloudflare: scheme，故 connect 走运行时动态导入；
// 类型用 typeof import（编译期擦除）。
//
// 必须带 webpackIgnore：webpack 对 import(表达式) 会生成一个 context stub，运行期恒定
// 抛 `Cannot find module '<specifier>'`（不是编译报错，而是静默失败——曾导致四类通知
// 全部收不到邮件，被 sendSiteMail 的 try/catch 吞掉）。加 webpackIgnore 后该调用原样
// 保留为原生 import()，由 workerd 运行时按名字解析内置模块。
// 回归护栏：scripts/check-smtp-bundle.mjs 断言产物里没有该 stub。

type Connect = typeof import("cloudflare:sockets").connect;
type SocketHandle = ReturnType<Connect>;

async function loadConnect(): Promise<Connect> {
  const specifier = "cloudflare:sockets";
  const mod = (await import(/* webpackIgnore: true */ specifier)) as { connect: Connect };
  return mod.connect;
}

export interface SmtpConfig {
  host: string;
  port: number;
  user: string;
  pass: string;
}

const CRLF = "\r\n";
const TIMEOUT_MS = 20_000;

function b64(data: string): string {
  const bytes = new TextEncoder().encode(data);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

/** RFC 2047 编码头（UTF-8 中文主题/发件名） */
function encodeHeaderWord(text: string): string {
  return `=?UTF-8?B?${b64(text)}?=`;
}

class SmtpError extends Error {}

/** 从 ReadableStream 按行读（CRLF/LF 均可），返回解码行（去行尾） */
class LineReader {
  private reader: ReadableStreamDefaultReader<Uint8Array>;
  private buffer = "";

  constructor(readable: ReadableStream<Uint8Array>) {
    this.reader = readable.getReader();
  }

  async readLine(): Promise<string> {
    for (;;) {
      const idx = this.buffer.indexOf("\n");
      if (idx >= 0) {
        const line = this.buffer.slice(0, idx).replace(/\r$/, "");
        this.buffer = this.buffer.slice(idx + 1);
        return line;
      }
      const { value, done } = await this.reader.read();
      if (done) {
        if (this.buffer.length > 0) {
          const rest = this.buffer;
          this.buffer = "";
          return rest;
        }
        throw new SmtpError("连接意外关闭");
      }
      this.buffer += new TextDecoder().decode(value);
    }
  }

  release(): void {
    void this.reader.releaseLock();
  }
}

/** 读一个 SMTP 应答（含 250-xxx 多行续行），返回状态码 */
async function readReply(reader: LineReader): Promise<number> {
  for (;;) {
    const line = await reader.readLine();
    const code = Number(line.slice(0, 3));
    if (!Number.isFinite(code)) throw new SmtpError(`协议错误: ${line}`);
    if (line[3] !== "-") return code;
  }
}

class SmtpSession {
  constructor(
    private reader: LineReader,
    private writer: WritableStreamDefaultWriter<Uint8Array>,
  ) {}

  async reply(): Promise<number> {
    return readReply(this.reader);
  }

  async cmd(command: string, okCodes: number[], what: string): Promise<void> {
    await this.writer.write(new TextEncoder().encode(command + CRLF));
    const reply = await readReply(this.reader);
    if (!okCodes.includes(reply)) throw new SmtpError(`${what}失败（SMTP ${reply}）`);
  }

  async data(payload: string): Promise<void> {
    await this.writer.write(new TextEncoder().encode(payload));
  }

  /** 释放锁但不关闭底层连接（STARTTLS 升级前使用） */
  release(): void {
    this.reader.release();
    void this.writer.releaseLock();
  }

  async close(): Promise<void> {
    try {
      await this.writer.close();
    } catch {
      /* ignore */
    }
  }
}

export async function sendMail(
  cfg: SmtpConfig,
  from: string,
  fromName: string,
  to: string,
  subject: string,
  html: string,
): Promise<void> {
  const connect = await loadConnect();
  const secureTransport = cfg.port === 465 ? "on" : "starttls";
  let socket: SocketHandle = connect({ hostname: cfg.host, port: cfg.port }, { secureTransport, allowHalfOpen: false });
  let current: SocketHandle = socket; // 超时回调引用最新 socket（STARTTLS 后更新）
  let session = new SmtpSession(new LineReader(socket.readable), socket.writable.getWriter());

  // 超时：触发后关闭 socket 迫使在途读写出错，让 run() 的 finally 正常回收
  // （reader/writer/socket 不悬挂）；已确认送达后的 QUIT 阶段超时仅误报失败，邮件已投出。
  let timer: ReturnType<typeof setTimeout> | null = null;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      try {
        current.close();
      } catch {
        /* ignore */
      }
      reject(new SmtpError("SMTP 超时"));
    }, TIMEOUT_MS);
  });

  const run = async (): Promise<void> => {
    try {
      const greet = await session.reply();
      if (greet !== 220) throw new SmtpError(`连接失败（SMTP ${greet}）`);
      await session.cmd("EHLO onepo.local", [250], "EHLO");
      if (secureTransport === "starttls") {
        await session.cmd("STARTTLS", [220], "STARTTLS");
        // 释放读写锁（不关闭），升级 TLS 后用新 socket 继续会话
        session.release();
        socket = socket.startTls({ expectedServerHostname: cfg.host });
        current = socket;
        session = new SmtpSession(new LineReader(socket.readable), socket.writable.getWriter());
        await session.cmd("EHLO onepo.local", [250], "EHLO(TLS)");
      }
      await session.cmd("AUTH LOGIN", [334], "AUTH");
      await session.cmd(b64(cfg.user), [334], "AUTH USER");
      await session.cmd(b64(cfg.pass), [235], "AUTH PASS");
      await session.cmd(`MAIL FROM:<${from}>`, [250], "MAIL FROM");
      await session.cmd(`RCPT TO:<${to}>`, [250, 251], "RCPT TO");
      await session.cmd("DATA", [354], "DATA");
      await session.data(buildMessage(from, fromName, to, subject, html));
      const sent = await session.reply();
      if (sent !== 250) throw new SmtpError(`发送失败（SMTP ${sent}）`);
      try {
        await session.cmd("QUIT", [221], "QUIT");
      } catch {
        /* QUIT 失败不影响结果 */
      }
    } finally {
      try {
        await session.close();
      } catch {
        /* ignore */
      }
      void socket.close();
    }
  };

  try {
    await Promise.race([run(), deadline]);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

function buildMessage(from: string, fromName: string, to: string, subject: string, html: string): string {
  const body = b64(html)
    .match(/.{1,76}/g)!
    .join(CRLF);
  const dotStuffed = body
    .split(CRLF)
    .map((line) => (line.startsWith(".") ? "." + line : line))
    .join(CRLF);
  const headers = [
    `From: ${encodeHeaderWord(fromName)} <${from}>`,
    `To: <${to}>`,
    `Subject: ${encodeHeaderWord(subject)}`,
    `Date: ${new Date().toUTCString()}`,
    "MIME-Version: 1.0",
    'Content-Type: text/html; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
  ].join(CRLF);
  return `${headers}${CRLF}${CRLF}${dotStuffed}${CRLF}.${CRLF}`;
}
