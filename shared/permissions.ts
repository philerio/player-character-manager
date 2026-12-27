// Client visibility mirrors the campaign role. The Worker resolves this from
// the active database account and checks the target separately on every request.
export function campaignPermissions(
  player: { role?: unknown; territoriesEnabled?: unknown } | null | undefined,
) {
  const isDm = player?.role === "dm";
  return {
    isDm,
    territories:
      isDm ||
      player?.territoriesEnabled === true ||
      player?.territoriesEnabled === 1,
    retainers: true,
    playerManagement: isDm,
  };
}
