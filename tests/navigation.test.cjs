// With Composer dependencies and Playwright installed, run node --test tests/navigation.test.cjs.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

const config = {
    enabled: true,
    navigation: true,
    delay: 50,
    livewire: { enabled: true, ignorePolling: true, excludeActions: [] },
};

const html = `<!doctype html><html><head>
    <script src="/livewire.js" data-update-uri="/update" data-csrf="test" defer></script>
    <script src="/nloading.js" defer></script>
</head><body>
    <div id="nloading-overlay" x-persist="nloading-overlay" style="display:none"
        data-nloading-config='${JSON.stringify(config)}' aria-hidden="true">Loading</div>
    <div wire:id="form" wire:snapshot='{"data":{},"memo":{"id":"form","name":"form","children":[]},"checksum":"test"}' wire:effects="{}">
        <form wire:submit="save"><button>Save</button></form>
    </div>
    <a href="/next" wire:navigate>Next</a>
    <a href="/plain">Plain</a>
    <form id="switch" action="/switch" method="post">
        <button type="submit" name="company" value="2">Switch</button>
    </form>
</body></html>`;

async function openPanel(t, navigate) {
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
    t.after(() => browser.close());
    const page = await browser.newPage();
    page.setDefaultTimeout(3000);
    await page.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.pathname === '/livewire.js') {
            return route.fulfill({ path: process.env.LIVEWIRE_JS || path.resolve(__dirname, '../vendor/livewire/livewire/dist/livewire.js') });
        }
        if (url.pathname === '/nloading.js') {
            return route.fulfill({ path: path.resolve(__dirname, '../resources/js/nloading.js') });
        }
        if (['/next', '/update', '/switch'].includes(url.pathname)) return navigate(route);
        if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: html });
        return route.abort();
    });
    await page.goto('https://panel.test/');
    await page.waitForFunction(() => window.Livewire && document.querySelector('#nloading-overlay').dataset.nloadingInitialized);
    return page;
}

test('a native POST shows the overlay while the destination is pending', async t => {
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    const page = await openPanel(t, async route => {
        await pending;
        await route.fulfill({ contentType: 'text/html', body: html });
    });
    // Playwright waits for navigation before evaluating locators in the next page.
    // Sample the outgoing document before releasing the POST response.
    let visibleDuringPost;
    await page.exposeFunction('reportVisibility', visible => {
        visibleDuringPost = visible;
        release();
    });
    await page.evaluate(() => document.addEventListener('submit', () => {
        setTimeout(() => {
            const overlay = document.getElementById('nloading-overlay');
            window.reportVisibility(overlay.getAttribute('aria-hidden') === 'false' && overlay.getClientRects().length > 0);
        }, 250);
    }, { once: true }));
    const submitted = page.waitForRequest('**/switch');
    await page.getByText('Switch').click();
    const request = await submitted;
    assert.equal(request.method(), 'POST');
    assert.equal(request.postData(), 'company=2');
    assert.equal(visibleDuringPost, true);
    await page.waitForURL('**/switch');
    await page.locator('#nloading-overlay').waitFor({ state: 'hidden' });
});

test('a submit cancelled by a later handler leaves the overlay hidden', async t => {
    const page = await openPanel(t, route => route.abort());
    await page.evaluate(() => window.addEventListener('submit', event => event.preventDefault()));
    await page.getByText('Switch').click();
    await page.waitForTimeout(200);
    assert.equal(page.url(), 'https://panel.test/');
    assert.equal(await page.locator('#nloading-overlay').isVisible(), false);
});

test('a submitter targeting another frame leaves the current panel usable', async t => {
    const page = await openPanel(t, route => route.fulfill({ contentType: 'text/html', body: 'Done' }));
    await page.evaluate(() => {
        const frame = document.createElement('iframe');
        frame.name = 'other';
        document.body.append(frame);
        document.querySelector('#switch button').formTarget = 'other';
    });
    await page.getByText('Switch').click();
    await page.frameLocator('iframe').getByText('Done').waitFor();
    await page.waitForTimeout(200);
    assert.equal(await page.locator('#nloading-overlay').isVisible(), false);
});

test('a cancelled SPA visit and a prevented native link leave the panel usable', async t => {
    const page = await openPanel(t, route => route.fulfill({ contentType: 'text/html', body: html }));
    await page.evaluate(() => {
        document.addEventListener('livewire:navigate', event => event.preventDefault());
        document.querySelector('[href="/plain"]').addEventListener('click', event => event.preventDefault());
    });
    for (const label of ['Next', 'Plain']) {
        await page.getByText(label).click();
        await page.waitForTimeout(200);
        assert.equal(page.url(), 'https://panel.test/');
        assert.equal(await page.locator('#nloading-overlay').isVisible(), false);
    }
});

test('shows during the response wait and closes after a successful swap', async t => {
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    const page = await openPanel(t, async route => {
        await pending;
        await route.fulfill({ contentType: 'text/html', body: html });
    });
    await page.getByText('Next').click();
    await page.locator('#nloading-overlay[aria-hidden="false"]').waitFor();
    assert.equal(page.url(), 'https://panel.test/');
    release();
    await page.waitForURL('**/next');
    await page.locator('#nloading-overlay').waitFor({ state: 'hidden' });
});

test('a network failure releases the overlay without a DOM swap', async t => {
    let rejectRequest;
    const pending = new Promise(resolve => { rejectRequest = resolve; });
    const page = await openPanel(t, async route => {
        await pending;
        await route.abort('failed');
    });
    await page.evaluate(() => window.Livewire.navigate('/next'));
    await page.locator('#nloading-overlay').waitFor();
    rejectRequest();
    await page.locator('#nloading-overlay').waitFor({ state: 'hidden' });
});

for (const failure of [false, true]) {
    test(`Livewire form releases the overlay after ${failure ? 'network failure' : 'success'}`, async t => {
        let release;
        const pending = new Promise(resolve => { release = resolve; });
        const page = await openPanel(t, async route => {
            await pending;
            if (failure) return route.abort('failed');
            const [{ snapshot }] = route.request().postDataJSON().components;
            await route.fulfill({ json: { components: [{ snapshot, effects: { returns: [null] } }] } });
        });
        await page.getByText('Save').click();
        await page.locator('#nloading-overlay').waitFor();
        release();
        await page.locator('#nloading-overlay').waitFor({ state: 'hidden' });
    });
}

test('dismissing an unsaved changes prompt on a native link releases the overlay', async t => {
    const page = await openPanel(t, route => route.abort());
    await page.evaluate(() => window.addEventListener('beforeunload', event => event.preventDefault()));
    const dialog = page.waitForEvent('dialog').then(prompt => prompt.dismiss());
    await page.getByText('Plain').click();
    await dialog;
    await page.waitForTimeout(200);
    assert.equal(page.url(), 'https://panel.test/');
    assert.equal(await page.locator('#nloading-overlay').isVisible(), false);
});
