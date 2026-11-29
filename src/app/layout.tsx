import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "HDFC Mutual Fund FAQ | Groww Facts Desk",
  description:
    "Facts-only FAQ assistant for HDFC Mutual Fund schemes, using five approved Groww pages.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
