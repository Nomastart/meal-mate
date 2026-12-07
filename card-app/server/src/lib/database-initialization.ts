import { ServiceUnavailableException } from '@nestjs/common';
import { assertInitialized } from '../../scripts/mysql-init-state.js';

// The runtime script is retained in server.zip alongside dist/ and sql/.

/** Guard only operations that need these migrations or seed files. Never await at startup. */
export function requireDatabaseInitialization(files: string[]): void {
  try {
    assertInitialized(files);
  } catch (error: unknown) {
    const failure = error as { statusCode?: number; code?: string };
    if (failure.statusCode !== 503) throw error;
    throw new ServiceUnavailableException({
      code: failure.code,
      message: failure.code === 'DATABASE_INITIALIZATION_FAILED'
        ? '数据准备失败，请稍后重试' : '数据准备中，请稍后重试',
    });
  }
}
