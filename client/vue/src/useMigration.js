import { onUnmounted, ref, watch } from "vue";
import { getMigration, TERMINAL } from "./api.js";

/** Polls a job every 5 seconds until it reaches a terminal status. */
export function useMigration(idRef) {
  const job = ref(null);
  const error = ref(null);
  let timer;
  let generation = 0;

  watch(
    idRef,
    (id) => {
      clearTimeout(timer);
      const mine = ++generation;
      if (!id) return;
      const tick = async () => {
        try {
          const next = await getMigration(id);
          if (mine !== generation) return;
          job.value = next;
          error.value = null;
          if (!TERMINAL.has(next.status)) timer = setTimeout(tick, 5000);
        } catch (err) {
          if (mine !== generation) return;
          error.value = err.message;
          timer = setTimeout(tick, 15000);
        }
      };
      tick();
    },
    { immediate: true },
  );

  onUnmounted(() => {
    generation++;
    clearTimeout(timer);
  });

  return { job, error };
}
