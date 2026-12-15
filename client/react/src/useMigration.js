import { useEffect, useState } from "react";
import { getMigration, TERMINAL } from "./api.js";

/** Polls a job every 5 seconds until it reaches a terminal status. */
export function useMigration(id) {
  const [job, setJob] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!id) return undefined;
    let timer;
    let cancelled = false;
    const tick = async () => {
      try {
        const next = await getMigration(id);
        if (cancelled) return;
        setJob(next);
        setError(null);
        if (!TERMINAL.has(next.status)) timer = setTimeout(tick, 5000);
      } catch (err) {
        if (cancelled) return;
        setError(err.message);
        timer = setTimeout(tick, 15000);
      }
    };
    tick();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [id]);

  return { job, error };
}
