import { signal } from '@preact/signals';
export const route = signal(location.hash.slice(1) || '/home');
window.addEventListener('hashchange', () => { route.value = location.hash.slice(1) || '/home'; });
export const go = (r: string) => { location.hash = r; };
