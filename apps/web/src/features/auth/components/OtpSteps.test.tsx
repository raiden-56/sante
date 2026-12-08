import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { CodeStep, PhoneStep } from './OtpSteps';

describe('PhoneStep', () => {
  it('rejects an invalid mobile number without calling onSubmit', async () => {
    const onSubmit = vi.fn();
    render(<PhoneStep onSubmit={onSubmit} />);
    await userEvent.type(screen.getByLabelText(/mobile number/i), '12345');
    await userEvent.click(screen.getByRole('button', { name: /send code/i }));
    expect(await screen.findByText(/valid 10-digit indian mobile number/i)).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('normalises a valid number to +91 format', async () => {
    const onSubmit = vi.fn();
    render(<PhoneStep onSubmit={onSubmit} />);
    await userEvent.type(screen.getByLabelText(/mobile number/i), '98450 12345');
    await userEvent.click(screen.getByRole('button', { name: /send code/i }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith('+919845012345'));
  });
});

const baseProps = {
  sentTo: '+91••••••0010',
  resendIn: 0,
  onResend: () => undefined,
  onChangeNumber: () => undefined,
};

describe('CodeStep', () => {
  it('keeps only digits and requires all six', async () => {
    const onSubmit = vi.fn();
    render(<CodeStep {...baseProps} onSubmit={onSubmit} />);
    const input = screen.getByLabelText(/6-digit code/i);
    await userEvent.type(input, '12a3');
    expect(input).toHaveValue('123');
    await userEvent.click(screen.getByRole('button', { name: /verify and continue/i }));
    expect(await screen.findByText(/enter the 6-digit code/i)).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();

    await userEvent.type(input, '456');
    await userEvent.click(screen.getByRole('button', { name: /verify and continue/i }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith({ code: '123456', fullName: undefined }));
  });

  it('asks a new user for their name before creating the account', async () => {
    const onSubmit = vi.fn();
    render(<CodeStep {...baseProps} needName onSubmit={onSubmit} />);
    await userEvent.type(screen.getByLabelText(/6-digit code/i), '654321');
    await userEvent.click(screen.getByRole('button', { name: /create account/i }));
    expect(await screen.findByText(/enter your name/i)).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();

    await userEvent.type(screen.getByLabelText(/your full name/i), 'Asha Kulkarni');
    await userEvent.click(screen.getByRole('button', { name: /create account/i }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith({ code: '654321', fullName: 'Asha Kulkarni' }));
  });

  it('shows the development code hint only when the API returned one', () => {
    const { rerender } = render(<CodeStep {...baseProps} onSubmit={() => undefined} />);
    expect(screen.queryByTestId('otp-dev-hint')).not.toBeInTheDocument();
    rerender(<CodeStep {...baseProps} devCode="246810" onSubmit={() => undefined} />);
    expect(screen.getByTestId('otp-dev-hint')).toHaveTextContent(/development only.*246810/i);
  });

  it('disables resend while the cooldown runs', () => {
    render(<CodeStep {...baseProps} resendIn={17} onSubmit={() => undefined} />);
    expect(screen.getByRole('button', { name: /resend code in 17s/i })).toBeDisabled();
  });
});
