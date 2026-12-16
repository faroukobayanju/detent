export function formatXlm(stroops: bigint, decimals = 2): string {
  const negative = stroops < 0n;
  const abs = negative ? -stroops : stroops;
  const whole = abs / 10_000_000n;
  const frac = (abs % 10_000_000n).toString().padStart(7, "0").slice(0, decimals);
  const wholeStr = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${negative ? "-" : ""}${wholeStr}${decimals > 0 ? `.${frac}` : ""}`;
}

export function parseXlmToStroops(input: string): bigint {
  const cleaned = input.trim();
  if (!/^\d+(\.\d{1,7})?$/.test(cleaned)) {
    throw new Error("Enter a valid positive XLM amount (up to 7 decimals).");
  }
  const [whole, frac = ""] = cleaned.split(".");
  return BigInt(whole) * 10_000_000n + BigInt(frac.padEnd(7, "0"));
}

export function shortAddr(addr: string, start = 6, end = 6): string {
  if (!addr || addr.length <= start + end + 3) return addr;
  return `${addr.slice(0, start)}…${addr.slice(-end)}`;
}

export function stellarExpertTxUrl(txHash: string): string {
  return `https://stellar.expert/explorer/testnet/tx/${txHash}`;
}

export function stellarExpertContractUrl(contractId: string): string {
  return `https://stellar.expert/explorer/testnet/contract/${contractId}`;
}

export function stellarExpertAccountUrl(accountId: string): string {
  return `https://stellar.expert/explorer/testnet/account/${accountId}`;
}

export function formatTimestamp(isoOrEpoch: string | bigint | number): string {
  if (typeof isoOrEpoch === "string") {
    const d = new Date(isoOrEpoch);
    if (Number.isNaN(d.getTime())) return isoOrEpoch;
    return d.toISOString().replace("T", " ").replace("Z", " UTC");
  }
  const ms = Number(isoOrEpoch) * 1000;
  if (!ms) return "—";
  return new Date(ms).toISOString().replace("T", " ").replace(".000Z", " UTC");
}
