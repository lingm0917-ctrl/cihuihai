export interface VerifyCapDistResult {
  ok: boolean;
  errors: string[];
  apiBaseFound: string | null;
}

export function verifyCapDist(
  distDir: string,
  options?: { expectedApiBase?: string | null }
): VerifyCapDistResult;
