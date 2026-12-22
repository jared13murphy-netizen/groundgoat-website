import type { Metadata } from 'next'

// Reached only from the day-after-cancel email (owner 12/21): never listed
// by search engines, no menu link anywhere.
export const metadata: Metadata = {
  title: 'Tell us why you left | Ground Goat',
  robots: { index: false, follow: false },
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}
