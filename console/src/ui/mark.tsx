// Four blocks and a turn between them: a request finds its way at a crossroads.
export function Mark() {
  return <svg viewBox="0 0 24 24" aria-hidden><g fill="currentColor">{[[1, 1], [15, 1], [1, 15], [15, 15]].map(([x, y]) => <rect key={`${x} ${y}`} x={x} y={y} width="8" height="8" rx="2.2" />)}</g>
    <path d="M12 23v-8a3 3 0 0 1 3-3h8" fill="none" stroke="var(--color-road)" strokeWidth="2.6" /></svg>
}
