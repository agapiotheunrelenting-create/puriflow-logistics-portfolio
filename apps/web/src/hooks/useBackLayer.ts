import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

/* v140 (the owner, 19 October: "the same procedure in the driver's app"): Back closes what is open on the screen
   (Help, a sheet, the account menu) before it leaves the screen. Open, it takes a step in the history; Back takes the
   step and closes it; closed on the screen, its step is taken back quietly. Back between screens is the router's. */
let seq = 0;
type LayerState = { pfLayer?: string } | null;
const layerOf = (s: unknown) => (s as LayerState)?.pfLayer;

export function useBackLayer(open: boolean, close: () => void) {
  const navigate = useNavigate();
  const location = useLocation();
  const id = useRef(`layer-${++seq}`);
  const pushed = useRef(false);
  /* v159 (the owner, 22 October: "when you select count load it does not respond … most buttons … are not
     responding"): its step has landed in the history. A sheet that opens as it appears (the load count, Not
     delivered) pushed its step and, in the same moment, saw the location from before the step, took that for
     Back and closed itself: the button seemed to do nothing. Only a step away from its own, once it has
     landed, is Back. */
  const landed = useRef(false);
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (open && !pushed.current) {
      pushed.current = true;
      landed.current = false;
      navigate(`${location.pathname}${location.search}${location.hash}`, { state: { ...((location.state as object) ?? {}), pfLayer: id.current } });
    } else if (!open && pushed.current) {
      pushed.current = false;
      landed.current = false;
      if (layerOf(window.history.state?.usr) === id.current) navigate(-1);
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!pushed.current) return;
    if (layerOf(location.state) === id.current) { landed.current = true; return; }
    if (landed.current) { pushed.current = false; landed.current = false; closeRef.current(); }
  }, [location.key]); // eslint-disable-line react-hooks/exhaustive-deps
  /* v160 (Log out, from the account menu): gone from the screen, its step is taken back a moment later, and only if
     it is still the one showing. Signing out replaces it with the sign-in screen as the menu goes: taken back at once,
     it stepped back to Home after the sign-in screen, and the phone showed a blank page. */
  useEffect(() => () => {
    if (!pushed.current) return;
    pushed.current = false;
    setTimeout(() => { if (layerOf(window.history.state?.usr) === id.current) navigate(-1); }, 0);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}
