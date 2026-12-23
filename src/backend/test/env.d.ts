declare namespace Cloudflare {
  interface Env {
    WEBAURA_DB: D1Database;
    JOBS: Queue;
    TEST_MIGRATIONS: { name: string; queries: string[] }[];
  }
}
