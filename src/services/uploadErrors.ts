/**
 * Upload diagnostics.
 *
 * When a member cannot upload a photo we want to know before they complain:
 * the member, the device, the file, and the error are written to the
 * `upload_errors` table. Logging is strictly best effort — if the table is
 * missing or the network is down, the upload flow must carry on unchanged.
 */

import { supabaseMember } from '../lib/supabaseMember';

export interface UploadErrorInput {
  userId: string | null;
  stage: 'prepare' | 'upload' | 'profile-save';
  fileName?: string | null;
  fileType?: string | null;
  fileSize?: number | null;
  error: string;
  context?: string;
}

function deviceSummary(): string {
  if (typeof navigator === 'undefined') return 'unknown';
  return `${navigator.userAgent}`.slice(0, 400);
}

export async function logUploadError(input: UploadErrorInput): Promise<void> {
  if (!supabaseMember) return;
  try {
    await supabaseMember.from('upload_errors').insert({
      user_id: input.userId,
      stage: input.stage,
      file_name: (input.fileName || '').slice(0, 200) || null,
      file_type: (input.fileType || '').slice(0, 100) || null,
      file_size: input.fileSize ?? null,
      error: input.error.slice(0, 500),
      context: input.context ? input.context.slice(0, 300) : null,
      device: deviceSummary(),
    });
  } catch {
    /* diagnostics must never block a member */
  }
}
