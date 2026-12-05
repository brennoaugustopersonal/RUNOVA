import { useEffect, useRef } from 'react';

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea, input, select, [tabindex]:not([tabindex="-1"])';

type InertHTMLElement = HTMLElement & { inert?: boolean };

interface IsolationRecord {
  inert: boolean;
  inertAttribute: string | null;
  ariaHidden: string | null;
  count: number;
}

interface ModalStackEntry {
  token: object;
}

const isolationRecords = new WeakMap<InertHTMLElement, IsolationRecord>();
const modalStack: ModalStackEntry[] = [];
let scrollLockCount = 0;
let originalBodyOverflow = '';

function incrementIsolation(element: InertHTMLElement): void {
  let record = isolationRecords.get(element);
  if (!record) {
    record = {
      inert: element.inert === true,
      inertAttribute: element.getAttribute('inert'),
      ariaHidden: element.getAttribute('aria-hidden'),
      count: 0,
    };
    isolationRecords.set(element, record);
  }

  record.count += 1;
  element.inert = true;
  element.setAttribute('inert', '');
  element.setAttribute('aria-hidden', 'true');
}

function decrementIsolation(element: InertHTMLElement): void {
  const record = isolationRecords.get(element);
  if (!record) return;

  record.count -= 1;
  if (record.count > 0) return;

  element.inert = record.inert;
  if (record.inertAttribute == null) element.removeAttribute('inert');
  else element.setAttribute('inert', record.inertAttribute);
  if (record.ariaHidden == null) element.removeAttribute('aria-hidden');
  else element.setAttribute('aria-hidden', record.ariaHidden);
  isolationRecords.delete(element);
}

function lockBodyScroll(): void {
  if (scrollLockCount === 0) originalBodyOverflow = document.body.style.overflow;
  scrollLockCount += 1;
  document.body.style.overflow = 'hidden';
}

function unlockBodyScroll(): void {
  scrollLockCount = Math.max(0, scrollLockCount - 1);
  if (scrollLockCount === 0) document.body.style.overflow = originalBodyOverflow;
}

/**
 * Isola o fundo de um modal sem depender de portal. Como os diálogos do app
 * são renderizados dentro da árvore principal, marcamos apenas os ramos
 * irmãos ao longo do caminho até <body>; os ancestrais precisam continuar
 * visíveis porque contêm o próprio modal.
 *
 * O isolamento é referência-contada globalmente: um modal aninhado também
 * isola o modal inferior, e a restauração final independe da ordem de cleanup
 * do React quando vários diálogos desmontam no mesmo commit.
 */
function isolateModalLayer(container: HTMLElement): () => void {
  const layer = container.closest<HTMLElement>('[role="presentation"]') ?? container;
  const isolated = new Set<InertHTMLElement>();
  let node: HTMLElement = layer;

  while (node.parentElement && node.parentElement !== document.body) {
    const parent = node.parentElement;
    for (const child of Array.from(parent.children)) {
      if (child === node || !(child instanceof HTMLElement)) continue;
      const element = child as InertHTMLElement;
      if (!isolated.has(element)) {
        isolated.add(element);
        incrementIsolation(element);
      }
    }
    node = parent;
  }

  return () => {
    for (const element of isolated) decrementIsolation(element);
  };
}

/**
 * Acessibilidade de diálogo: trava o scroll do fundo, isola o conteúdo atrás
 * do modal com inert/aria-hidden, fecha apenas o modal do topo no Escape,
 * mantém o foco dentro dele e devolve o foco ao elemento de origem.
 */
export function useModalA11y(isOpen: boolean, onClose: () => void) {
  const containerRef = useRef<HTMLDivElement>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  const stackEntryRef = useRef<ModalStackEntry | null>(null);

  if (!stackEntryRef.current) stackEntryRef.current = { token: {} };

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return undefined;

    previouslyFocusedRef.current = document.activeElement as HTMLElement | null;
    const stackEntry = stackEntryRef.current;
    if (!stackEntry) return undefined;

    lockBodyScroll();
    modalStack.push(stackEntry);

    const container = containerRef.current;
    const focusFirst = () => {
      if (!container) return;
      const focusable = container.querySelectorAll<HTMLElement>(FOCUSABLE);
      (focusable[0] ?? container).focus({ preventScroll: true });
    };

    // O foco entra antes do isolamento para nunca deixar o elemento ativo
    // dentro de uma árvore aria-hidden/inert.
    focusFirst();
    const restoreIsolation = container ? isolateModalLayer(container) : () => {};

    const isTopModal = () => modalStack[modalStack.length - 1] === stackEntry;

    const onKeyDown = (event: KeyboardEvent) => {
      if (!isTopModal()) return;

      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;

      const currentContainer = containerRef.current;
      if (!currentContainer) return;
      const focusable = Array.from(currentContainer.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.offsetParent !== null
      );
      if (focusable.length === 0) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      const stackIndex = modalStack.lastIndexOf(stackEntry);
      if (stackIndex >= 0) modalStack.splice(stackIndex, 1);
      restoreIsolation();
      unlockBodyScroll();
      previouslyFocusedRef.current?.focus?.({ preventScroll: true });
    };
  }, [isOpen]);

  return containerRef;
}
