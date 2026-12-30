import type { ReactNode } from 'react'

// Without a title where the page itself is called what the rows are about.
export function Group({ title, action, children }: { title?: string; action?: ReactNode; children: ReactNode }) {
  return <section className="group">{title && <div className="block-head"><h2>{title}</h2>{action}</div>}<ul className="panel rows">{children}</ul></section>
}
