/**
 * Fire N concurrent withdrawals at one endpoint and report whether money was lost.
 *
 * Usage:
 *   npm run race -- buggy
 *   npm run race -- atomic | pessimistic | optimistic
 * Options: --base-url http://localhost:3000 --start 150 --amount 100 --requests 2
 */
const variants = ['buggy', 'atomic', 'pessimistic', 'optimistic'] as const;

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
}

async function main() {
  const variant = process.argv[2];
  if (!variants.includes(variant as (typeof variants)[number])) {
    console.error(`Usage: npm run race -- <${variants.join('|')}>`);
    process.exit(1);
  }
  const base = arg('base-url', 'http://localhost:3000');
  const wallet = Number(arg('wallet', '1'));
  const start = Number(arg('start', '150'));
  const amount = Number(arg('amount', '100'));
  const n = Number(arg('requests', '2'));

  const post = (path: string, body: unknown) =>
    fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });

  const reset = await post(`/wallets/${wallet}/reset`, { balance: start });
  if (!reset.ok) throw new Error(`reset failed: ${reset.status} ${await reset.text()}`);
  console.log(`Reset wallet ${wallet} to ${start}. Firing ${n} x withdraw ${amount} at /${variant}\n`);

  const responses = await Promise.all(
    Array.from({ length: n }, () => post(`/wallets/${wallet}/withdraw/${variant}`, { amount })),
  );
  const bodies = await Promise.all(responses.map((r) => r.text()));
  responses.forEach((r, i) => console.log(`  request ${i + 1}: ${r.status} ${bodies[i]}`));

  const final = (await (await fetch(`${base}/wallets/${wallet}`)).json()).balance;
  const succeeded = responses.filter((r) => r.status === 200).length;
  const withdrawn = succeeded * amount;

  // Invariant: money still in the wallet + money paid out must equal what we started with.
  console.log(`\nSucceeded: ${succeeded}   paid out: ${withdrawn}   final balance in DB: ${final}`);
  console.log(`Invariant: balance + paid out = ${final + withdrawn}  (must equal ${start})`);

  if (responses.some((r) => r.status === 501)) {
    console.log("\n⏳ Not implemented yet. That's your exercise.");
  } else if (final + withdrawn !== start) {
    console.log("\n❌ LOST UPDATE: money was paid out that the balance doesn't reflect.");
  } else {
    console.log('\n✅ Consistent: the balance matches what was actually withdrawn.');
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
