import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "บัญชีคู่เรา | สมุดบัญชีของเรา",
  description: "บันทึกรายรับรายจ่าย บิล งบ และเป้าหมายออมเงินร่วมกัน",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="th">
      <body>{children}</body>
    </html>
  );
}
