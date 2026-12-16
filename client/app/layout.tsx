import "./style.css";
export const metadata = {
  title: "FixtureForge — Relational test data",
  description:
    "Build a schema and generate connected SQL, CSV and JSON fixtures.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
