import { ChevronLeft } from 'lucide-react'
import type { ReactNode } from 'react'

// The head of one key, project or person: back to the list, the name and what one may do with it.
export function PageHead({ back, to, title, about, children }: { back: string; to: string; title: ReactNode; about?: ReactNode; children?: ReactNode }) {
  return <><a className="back" href={to}><ChevronLeft aria-hidden />{back}</a><header className="page-head one-head"><div className="two grow"><h1>{title}</h1>{about && <div className="one-about">{about}</div>}</div>{children}</header></>
}
