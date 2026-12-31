import { emitHistogram } from '#services/telemetry/emitHistogram';
import { markSinceStart } from '#utils/measureMarks';

/**
 * The moments a cold launch passes before held data is ready. Hydration's is
 * `app_js_entry_to_store_ready_ms`, from the same start.
 */
export type LaunchStage =
  | 'storage_open'
  | 'restore_start'
  | 'restore_end'
  | 'held_data_ready';

const reported = new Set<LaunchStage>();

/**
 * Once per launch: when `stage` was reached, measured from the app's start,
 * the origin every startup figure uses. A measuring build also logs it.
 */
export function launchStage(stage: LaunchStage): void {
  if (reported.has(stage)) return;
  reported.add(stage);
  const { __APP_START_TIMESTAMP: startedAt } = globalThis as {
    __APP_START_TIMESTAMP?: number;
  };
  if (startedAt === undefined) return;
  emitHistogram('app_launch_stage_ms', Date.now() - startedAt, { stage });
  markSinceStart(`launch:${stage}`);
}

/** @internal Test seam: a new launch. */
export function resetLaunchStages(): void {
  reported.clear();
}
