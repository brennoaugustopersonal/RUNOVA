// @vitest-environment jsdom
import { useState, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useModalA11y } from '../hooks/useModalA11y';

function Modal({ onClose }: { onClose: () => void }) {
  const containerRef = useModalA11y(true, onClose);

  return (
    <div role="presentation">
      <button type="button" tabIndex={-1}>backdrop</button>
      <div ref={containerRef} role="dialog" aria-modal="true" tabIndex={-1}>
        <button type="button">primeiro</button>
        <button type="button">segundo</button>
      </div>
    </div>
  );
}

function Harness({ onClose = vi.fn() }: { onClose?: () => void }) {
  const [open, setOpen] = useState(false);

  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>abrir</button>
      {open && <Modal onClose={() => {
        onClose();
        setOpen(false);
      }} />}
    </div>
  );
}

function LayeredModal({
  label,
  onClose,
  children,
}: {
  label: string;
  onClose: () => void;
  children?: ReactNode;
}) {
  const containerRef = useModalA11y(true, onClose);

  return (
    <div role="presentation" data-layer={label}>
      <div ref={containerRef} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1}>
        {children}
      </div>
    </div>
  );
}

function NestedHarness() {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  return (
    <div>
      <button type="button" onClick={() => setSettingsOpen(true)}>abrir configurações</button>
      {settingsOpen && (
        <LayeredModal label="configurações" onClose={() => setSettingsOpen(false)}>
          <button type="button" onClick={() => setConfirmOpen(true)}>apagar histórico</button>
        </LayeredModal>
      )}
      {confirmOpen && (
        <LayeredModal label="confirmar" onClose={() => setConfirmOpen(false)}>
          <button type="button" onClick={() => setConfirmOpen(false)}>cancelar</button>
          <button
            type="button"
            onClick={() => {
              setConfirmOpen(false);
              setSettingsOpen(false);
            }}
          >
            confirmar tudo
          </button>
        </LayeredModal>
      )}
    </div>
  );
}

describe('useModalA11y', () => {
  it('isola o conteúdo externo com inert/aria-hidden e restaura ao fechar', () => {
    const { rerender } = render(<Harness />);
    const openButton = screen.getByRole('button', { name: 'abrir' });

    fireEvent.click(openButton);

    expect(openButton.getAttribute('aria-hidden')).toBe('true');
    expect(openButton.hasAttribute('inert')).toBe(true);
    expect(document.body.style.overflow).toBe('hidden');

    rerender(<Harness />);
    fireEvent.keyDown(document, { key: 'Escape' });

    expect(openButton.getAttribute('aria-hidden')).toBeNull();
    expect(openButton.hasAttribute('inert')).toBe(false);
    expect(document.body.style.overflow).toBe('');
  });

  it('foca o modal ao abrir, fecha no Escape e devolve o foco à origem', () => {
    function StatefulHarness() {
      const [open, setOpen] = useState(false);
      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>abrir estado</button>
          {open && <Modal onClose={() => setOpen(false)} />}
        </div>
      );
    }

    render(<StatefulHarness />);
    const openButton = screen.getByRole('button', { name: 'abrir estado' });
    openButton.focus();
    fireEvent.click(openButton);

    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'primeiro' }));

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(openButton);
  });

  it('não reinicializa o foco quando a identidade do callback muda', () => {
    function UnstableCallbackHarness() {
      const [open, setOpen] = useState(false);
      const [tick, setTick] = useState(0);
      return (
        <div>
          <span>{tick}</span>
          <button type="button" onClick={() => setOpen(true)}>abrir instável</button>
          <button type="button" onClick={() => setTick((value) => value + 1)}>tick</button>
          {open && <Modal onClose={() => setOpen(false)} />}
        </div>
      );
    }

    render(<UnstableCallbackHarness />);
    const tick = screen.getByRole('button', { name: 'tick' });
    fireEvent.click(screen.getByRole('button', { name: 'abrir instável' }));
    const second = screen.getByRole('button', { name: 'segundo' });
    second.focus();

    fireEvent.click(tick);

    expect(document.activeElement).toBe(second);
  });

  it('Escape fecha apenas o modal do topo e reexpõe o modal inferior', () => {
    render(<NestedHarness />);
    const outside = screen.getByRole('button', { name: 'abrir configurações' });
    fireEvent.click(outside);
    fireEvent.click(screen.getByRole('button', { name: 'apagar histórico' }));

    const settingsLayer = document.querySelector('[data-layer="configurações"]');
    expect(settingsLayer?.getAttribute('aria-hidden')).toBe('true');

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(screen.queryByRole('dialog', { name: 'confirmar' })).toBeNull();
    expect(screen.getByRole('dialog', { name: 'configurações' })).toBeDefined();
    expect(settingsLayer?.getAttribute('aria-hidden')).toBeNull();
    expect(outside.getAttribute('aria-hidden')).toBe('true');

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(screen.queryByRole('dialog', { name: 'configurações' })).toBeNull();
    expect(outside.getAttribute('aria-hidden')).toBeNull();
    expect(outside.hasAttribute('inert')).toBe(false);
    expect(document.body.style.overflow).toBe('');
  });

  it('restaura o fundo quando modais aninhados desmontam no mesmo commit', () => {
    render(<NestedHarness />);
    const outside = screen.getByRole('button', { name: 'abrir configurações' });
    fireEvent.click(outside);
    fireEvent.click(screen.getByRole('button', { name: 'apagar histórico' }));

    fireEvent.click(screen.getByRole('button', { name: 'confirmar tudo' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(outside.getAttribute('aria-hidden')).toBeNull();
    expect(outside.hasAttribute('inert')).toBe(false);
    expect(document.body.style.overflow).toBe('');
  });
});
