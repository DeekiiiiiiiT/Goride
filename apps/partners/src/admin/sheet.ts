import { useLocation, useNavigate } from 'react-router-dom';

/** A page's own sheets live in the browser's history, so Back closes them. */
export function useSheet() { const loc = useLocation(); const nav = useNavigate(); return { sheet: (loc.state as { sheet?: string } | null)?.sheet ?? null, open: (sheet: string) => nav(loc.pathname + loc.search, { state: { sheet } }), close: () => { if ((window.history.state?.usr as { sheet?: string } | null)?.sheet) nav(-1); } }; }
