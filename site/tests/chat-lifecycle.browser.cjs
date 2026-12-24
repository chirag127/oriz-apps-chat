// Offline regression, with an isolated Playwright CLI session and local Astro dev server on port 4887.
// Temporarily copy chat-lifecycle.fixture.astro to src/pages/repair087-fixture.astro.
// Run: playwright-cli -s=repair087 run-code --filename=tests/chat-lifecycle.browser.cjs
// Remove the temporary route afterward; never include the fixture in a release build.
async page => {
  const failures = [];
  const checks = [];
  const check = (condition, name) => (condition ? checks : failures).push(name);
  await page.context().route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
  await page.addInitScript(() => {
    const requests = [];
    window.__chatFixture = {
      requests,
      delta(index, text) { requests[index].controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`)); },
      finish(index) { requests[index].controller.close(); },
      fail(index) { requests[index].controller.error(new Error('Synthetic provider failure')); },
    };
    const original = window.fetch;
    window.fetch = (url, options) => {
      if (String(url) !== 'https://text.pollinations.ai/openai') return original(url, options);
      return Promise.resolve(new Response(new ReadableStream({ start(controller) {
        requests.push({ controller, signal: options.signal });
      } }), { headers: { 'Content-Type': 'text/event-stream' } }));
    };
  });
  await page.goto('about:blank');
  await page.goto('http://127.0.0.1:4887/apps/chat/repair087-fixture');
  await page.getByRole('textbox', { name: 'Message', exact: true }).waitFor();
  await page.locator('#chat-provider').selectOption('pollinations');
  await page.evaluate(async () => { const { clearAll } = await import('/apps/chat/src/lib/history.ts'); await clearAll(); });
  const send = async text => {
    await page.getByRole('textbox', { name: 'Message', exact: true }).fill(text);
    await page.getByRole('button', { name: 'Send', exact: true }).click();
  };
  const count = async n => page.waitForFunction(n => window.__chatFixture.requests.length === n, n);
  const delta = async (n, text) => {
    await page.evaluate(([n, text]) => window.__chatFixture.delta(n, text), [n, text]);
    await page.getByText(text, { exact: true }).waitFor();
  };
  const saved = () => page.evaluate(async () => { const { listConversations } = await import('/apps/chat/src/lib/history.ts'); return listConversations(); });
  const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await send('First synthetic chat');
  await count(1);
  await delta(0, 'Retained partial');
  await page.getByRole('button', { name: 'New chat', exact: true }).click();
  await send('Second synthetic chat');
  await count(2);
  await page.evaluate(() => {
    window.__chatFixture.delta(0, 'STALE FIRST RESPONSE');
    window.__chatFixture.finish(0);
  });
  await settle();
  check(await page.getByRole('button', { name: 'Stop', exact: true }).isVisible(), 'F01 old completion preserves replacement Stop');
  check(!(await page.locator('.chat-stream').innerText()).includes('STALE FIRST RESPONSE'), 'F01 late delta cannot enter new conversation');
  let records = await saved();
  check(!records.some(c => c.messages.some(m => m.content.includes('STALE FIRST RESPONSE'))), 'F01 late delta cannot persist in another conversation');
  check(records.some(c => c.title === 'First synthetic chat' && c.messages.some(m => m.content === 'Retained partial')), 'F01 Stop retains originating partial snapshot');
  if (await page.getByRole('button', { name: 'Stop', exact: true }).isVisible()) {
    await page.getByRole('button', { name: 'Stop', exact: true }).click();
    check(await page.evaluate(() => window.__chatFixture.requests[1].signal.aborted), 'F01 replacement request remains abortable');
  }
  await page.evaluate(() => window.__chatFixture.finish(1));
  await settle();
  await page.getByRole('button', { name: 'New chat', exact: true }).click();
  await send('Failed before delta');
  await count(3);
  records = await saved();
  check(records.some(c => c.title === 'Failed before delta'), 'F02 submitted message saved before completion');
  await page.evaluate(() => window.__chatFixture.fail(2));
  await page.getByText(/Synthetic provider failure/).waitFor();
  records = await saved();
  check(records.some(c => c.title === 'Failed before delta'), 'F02 error before first delta retains submitted message');
  await page.getByRole('button', { name: 'New chat', exact: true }).click();
  await send('Failed after delta');
  await count(4);
  await delta(3, 'Useful partial response');
  await page.evaluate(() => window.__chatFixture.fail(3));
  await page.getByText(/Synthetic provider failure/).waitFor();
  records = await saved();
  check(records.some(c => c.title === 'Failed after delta' && c.messages.some(m => m.content === 'Useful partial response')), 'F02 provider error saves partial response');
  await page.getByRole('button', { name: 'New chat', exact: true }).click();
  if (records.some(c => c.title === 'Failed after delta')) {
    await page.getByRole('button', { name: 'Failed after delta', exact: true }).click();
    check(await page.getByText('Useful partial response', { exact: true }).isVisible(), 'F02 failed partial reopens from history');
  }
  await page.getByRole('button', { name: 'New chat', exact: true }).click();
  await send('Deleted while streaming');
  await count(5);
  await delta(4, 'Delete this partial');
  await page.getByRole('button', { name: 'Delete Deleted while streaming', exact: true }).click();
  await settle();
  records = await saved();
  check(!records.some(c => c.title === 'Deleted while streaming'), 'F01 deleting active chat does not resurrect its snapshot');
  check(await page.evaluate(() => window.__chatFixture.requests[4].signal.aborted), 'F01 deleting active chat aborts its request');
  await page.evaluate(() => window.__chatFixture.finish(4));
  await settle();
  records = await saved();
  check(!records.some(c => c.title === 'Deleted while streaming'), 'F01 late completion cannot restore deleted chat');
  await send('Stop and resend');
  await count(6);
  await delta(5, 'First stopped partial');
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await send('Replacement turn');
  await count(7);
  await page.evaluate(() => window.__chatFixture.fail(5));
  await settle();
  check(await page.getByRole('button', { name: 'Stop', exact: true }).isVisible(), 'F01 stale aborted error preserves same-chat replacement');
  await delta(6, 'Replacement answer');
  await page.evaluate(() => window.__chatFixture.finish(6));
  await page.getByRole('button', { name: 'Send', exact: true }).waitFor();
  records = await saved();
  check(records.some(c => c.title === 'Stop and resend' && c.messages.map(m => m.content).join('|') === 'Stop and resend|First stopped partial|Replacement turn|Replacement answer'), 'F01 Stop retains partial and replacement completion saves both turns');
  await page.getByRole('button', { name: 'New chat', exact: true }).click();
  await send('Switch to history');
  await count(8);
  await delta(7, 'History switch partial');
  await page.getByRole('button', { name: 'Stop and resend', exact: true }).click();
  await page.evaluate(() => window.__chatFixture.fail(7));
  await settle();
  check((await page.locator('.chat-stream').innerText()).includes('Replacement answer'), 'F01 history switch remains on selected conversation');
  check(!(await page.locator('.chat-stream').innerText()).includes('History switch partial'), 'F01 history switch excludes originating partial');
  records = await saved();
  check(records.some(c => c.title === 'Switch to history' && c.messages.some(m => m.content === 'History switch partial')), 'F01 history switch retains originating snapshot');
  if (failures.length) throw new Error(JSON.stringify({ checks, failures }));
  return { checks, failures };
}
