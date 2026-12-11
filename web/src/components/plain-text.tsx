/* 纯文本渲染：评论/留言/回复不支持 Markdown，按原文展示（React 自动转义防 XSS），换行转 <br> */
export function PlainText({ text }: { text: string }) {
  const lines = text.split(/\r?\n/);
  return (
    <>
      {lines.map((line, i) => (
        <span key={i}>
          {line}
          {i < lines.length - 1 ? <br /> : null}
        </span>
      ))}
    </>
  );
}
