// Before the first paint. A file of its own, because pages run no inline scripts.
try { const theme = localStorage.getItem('ix-theme'); if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme } catch {}
