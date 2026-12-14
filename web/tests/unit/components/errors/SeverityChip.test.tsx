import { render, screen } from '@testing-library/react';
import SeverityChip from '@/components/errors/SeverityChip';

describe('SeverityChip', () => {
  it.each([
    ['info', 'MuiChip-colorInfo', 'MuiChip-filled'],
    ['warning', 'MuiChip-colorWarning', 'MuiChip-filled'],
    ['error', 'MuiChip-colorError', 'MuiChip-outlined'],
    ['critical', 'MuiChip-colorError', 'MuiChip-filled'],
  ] as const)('%s は色 %s と形 %s で表示する', (severity, colorClass, variantClass) => {
    render(<SeverityChip severity={severity} />);

    const chip = screen.getByText(severity).closest('.MuiChip-root');
    expect(chip).toHaveClass(colorClass);
    expect(chip).toHaveClass(variantClass);
  });

  it('error と critical は見た目の形が違う', () => {
    const { container: errorContainer } = render(<SeverityChip severity="error" />);
    const { container: criticalContainer } = render(<SeverityChip severity="critical" />);

    expect(errorContainer.firstElementChild?.className).not.toBe(
      criticalContainer.firstElementChild?.className
    );
  });
});
