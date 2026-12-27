if (process.env.PCM_LOCAL_DEV !== "yes") {
  throw Error(
    "Local fork only. Start via node scripts/local.mjs. Cloudflare publishing is disabled.",
  );
}
