import './globals.css';
export const metadata = { title: 'PrepKit — interview prep that does its homework', description: 'Paste a job description and a company site; get a researched, editable interview kit.' };
export default function RootLayout({ children }) {
  return (<html lang="en"><body><a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-white focus:p-2">Skip to content</a>{children}</body></html>);
}
