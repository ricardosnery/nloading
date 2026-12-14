(() => {
    const initialize = () => {
        const root = document.getElementById('nloading-overlay');

        if (!root || root.dataset.nloadingInitialized === 'true') return;

        const config = JSON.parse(root.dataset.nloadingConfig ?? '{}');

        if (!config.enabled) return;

        root.dataset.nloadingInitialized = 'true';

        let activeOperations = 0;
        let showTimer = null;
        let navigation = null;

        const show = () => {
            if (showTimer !== null) return;
            showTimer = window.setTimeout(() => {
                root.style.display = 'flex';
                root.setAttribute('aria-hidden', 'false');
            }, config.delay);
        };

        const hideIfIdle = () => {
            if (activeOperations > 0 || navigation) return;
            window.clearTimeout(showTimer);
            showTimer = null;
            root.style.display = 'none';
            root.setAttribute('aria-hidden', 'true');
        };

        const begin = () => {
            activeOperations++;
            show();
        };

        const finish = () => {
            activeOperations = Math.max(0, activeOperations - 1);
            hideIfIdle();
        };

        if (config.navigation) {
            let timeout;
            const finishNavigation = () => {
                window.clearTimeout(timeout);
                navigation = null;
                hideIfIdle();
            };

            const startNavigation = (destination) => {
                navigation = new URL(destination, document.baseURI);
                navigation.hash = '';
                show();
                // Some browsers do not report failed requests through Resource Timing.
                window.clearTimeout(timeout);
                timeout = window.setTimeout(finishNavigation, 30000);
            };

            document.addEventListener('alpine:navigate', event => {
                // Livewire forwards preventDefault() from its own cancelable event.
                if (event.defaultPrevented) return;
                startNavigation(event.detail.url);
                const pending = navigation;
                queueMicrotask(() => {
                    if (event.defaultPrevented && navigation === pending) finishNavigation();
                });
            });
            document.addEventListener('alpine:navigated', finishNavigation);
            window.addEventListener('pageshow', finishNavigation);
            window.addEventListener('beforeunload', event => {
                window.setTimeout(() => {
                    if (event.defaultPrevented) finishNavigation();
                }, 0);
            });

            // A failed SPA fetch does not emit alpine:navigated.
            if (window.PerformanceObserver?.supportedEntryTypes?.includes('resource')) {
                const observer = new PerformanceObserver(list => {
                    for (const entry of list.getEntries()) {
                        if (entry.initiatorType === 'fetch' && entry.name === navigation?.href && entry.responseStatus === 0) {
                            finishNavigation();
                        }
                    }
                });
                observer.observe({ type: 'resource' });
            }

            document.addEventListener('submit', event => {
                const form = event.target;
                if (!(form instanceof HTMLFormElement) || event.defaultPrevented) return;

                // Wait for Livewire and other submit handlers to cancel the native navigation.
                window.setTimeout(() => {
                    if (event.defaultPrevented || !form.isConnected) return;

                    const attribute = name => event.submitter?.getAttribute('form' + name) ?? form.getAttribute(name);
                    const target = attribute('target') ?? document.querySelector('base[target]')?.target;
                    if (target && target.toLowerCase() !== '_self') return;
                    if (attribute('method')?.toLowerCase() === 'dialog') return;

                    const destination = new URL(attribute('action') || window.location.href, document.baseURI);
                    if (destination.origin === window.location.origin) startNavigation(destination);
                }, 0);
            });

            document.addEventListener('click', event => {
                const link = event.target.closest('a[href]');
                if (!link || event.defaultPrevented || event.button !== 0 || link.target || link.hasAttribute('download')) return;
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

                const destination = new URL(link.href, window.location.href);
                if (destination.origin !== window.location.origin) return;
                if (destination.pathname === window.location.pathname && destination.search === window.location.search) return;

                // Let later handlers cancel ordinary links before showing the overlay.
                window.setTimeout(() => {
                    if (!event.defaultPrevented) startNavigation(destination);
                }, 0);
            });
        }

        if (!config.livewire.enabled) return;

        const componentIsPolling = (componentElement) => {
            const hasPollDirective = (element) => Array.from(element.attributes).some((attribute) => attribute.name.startsWith('wire:poll'));
            if (hasPollDirective(componentElement)) return true;

            return Array.from(componentElement.querySelectorAll('*')).some((element) => {
                if (!hasPollDirective(element)) return false;

                let owner = element;
                while (owner && owner !== componentElement && !owner.hasAttribute('wire:id')) owner = owner.parentElement;

                return owner === componentElement;
            });
        };

        const registerMessages = () => {
            window.Livewire.interceptMessage(({ message, onFinish }) => {
                const actionsExcluded = (message.payload.calls ?? []).some(call => config.livewire.excludeActions.includes(call.method));
                const pollingIgnored = config.livewire.ignorePolling && componentIsPolling(message.component.el);

                if (actionsExcluded || pollingIgnored) return;

                begin();
                onFinish(finish);
            });
        };

        if (window.Livewire) registerMessages();
        else document.addEventListener('livewire:init', registerMessages, { once: true });
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initialize, { once: true });
    } else {
        initialize();
    }
})();
