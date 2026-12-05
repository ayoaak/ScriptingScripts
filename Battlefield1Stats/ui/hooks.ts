import { useEffect, useState } from "scripting";
import { Session } from "../core/session";
export function useSession(session: Session) {
  const [, repaint] = useState(0);
  useEffect(() => session.subscribe(() => repaint(value => value + 1)), [session]);
}
