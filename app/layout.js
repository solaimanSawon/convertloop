import "./globals.css";

export const metadata = {
  title: "ConvertLoop — AI lead capture, booking & follow-up automation",
  description:
    "ConvertLoop gives every brand you manage a smart chat widget that captures and qualifies leads, books appointments, and follows up automatically by email and WhatsApp.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
