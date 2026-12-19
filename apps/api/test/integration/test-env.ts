export const TEST_DATABASE_URL =
  process.env.LISA_TEST_DATABASE_URL ?? 'postgres://lisa:lisa_dev_only@127.0.0.1:45432/lisa_test';
export const TEST_REDIS_URL = process.env.LISA_TEST_REDIS_URL ?? 'redis://127.0.0.1:46379/1';
export const TEST_ORIGIN = 'http://127.0.0.1:4300';
