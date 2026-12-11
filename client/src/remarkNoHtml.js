// Turns off markdown's raw-HTML syntax, so "<script>" or "a < b" is just text.
// Done in the parser rather than by backslash-escaping "<" beforehand: the
// backslash stays visible inside code spans and code blocks.
export default function remarkNoHtml() {
  const data = this.data();
  (data.micromarkExtensions ||= []).push({ disable: { null: ["htmlFlow", "htmlText"] } });
}
