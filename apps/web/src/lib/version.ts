/** "5.10.0" > "5.9.1"; anything after "-" (pre-release) is ignored. */
export const isNewer = (latest: string, current: string) => {
  const [a, b] = [latest, current].map((v) => v.split("-")[0]!.split(".").map(Number));
  for (let i = 0; i < 3; i++) if ((a![i] ?? 0) !== (b![i] ?? 0)) return (a![i] ?? 0) > (b![i] ?? 0);
  return false;
};
