import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import type { OfferDTO } from '@santhe/shared';
import i18n from '@/app/i18n';
import { ProductCard, type ProductCardProps } from './ProductCard';

const offer = (over: Partial<OfferDTO> = {}): OfferDTO => ({
  sourceType: 'WAREHOUSE',
  sourceId: 'wh-1',
  sourceName: 'SANTHE Gadag Dark Store',
  variantId: 'v-1',
  variantLabel: '1 kg',
  mrpPaise: 3800,
  pricePaise: 3000,
  discountPct: 21,
  availableQty: 12,
  inStock: true,
  distanceKm: 1.2,
  etaMinutes: 18,
  ...over,
});

const product = (over: Partial<ProductCardProps['product']> = {}): ProductCardProps['product'] => ({
  id: 'p-1',
  slug: 'tomato-local',
  name: 'Tomato (Local)',
  nameKn: 'ಟೊಮೆಟೊ (ಸ್ಥಳೀಯ)',
  imageUrl: null,
  categorySlug: 'fresh-vegetables',
  brandName: null,
  rating: 4.4,
  ratingCount: 12,
  isLocalSpecial: false,
  offer: offer(),
  listPrice: { variantId: 'v-1', variantLabel: '1 kg', mrpPaise: 3800, pricePaise: 3000 },
  ...over,
});

const renderCard = (props: Partial<ProductCardProps> = {}) =>
  render(
    <MemoryRouter>
      <ProductCard product={product()} {...props} />
    </MemoryRouter>,
  );

afterEach(async () => {
  if (i18n.language !== 'en') await act(async () => {
    await i18n.changeLanguage('en');
  });
});

describe('ProductCard', () => {
  it('shows name, pack size, price, MRP, discount and the API ETA', () => {
    renderCard();
    expect(screen.getByRole('article', { name: 'Tomato (Local)' })).toBeInTheDocument();
    expect(screen.getByText('1 kg')).toBeInTheDocument();
    expect(screen.getByTestId('price')).toHaveTextContent('₹30');
    expect(screen.getByLabelText('MRP ₹38')).toBeInTheDocument();
    expect(screen.getByText('21% off')).toBeInTheDocument();
    expect(screen.getByText('18 min')).toBeInTheDocument();
  });

  it('adds to cart from the ADD button', async () => {
    const onAdd = vi.fn();
    renderCard({ onAdd });
    await userEvent.click(screen.getByRole('button', { name: /add tomato/i }));
    expect(onAdd).toHaveBeenCalledTimes(1);
  });

  it('turns into a quantity stepper once in the cart and respects available stock', async () => {
    const onIncrement = vi.fn();
    const onDecrement = vi.fn();
    renderCard({ quantity: 12, onIncrement, onDecrement });
    expect(screen.getByRole('group', { name: '12 in cart' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Increase quantity' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Decrease quantity' }));
    expect(onDecrement).toHaveBeenCalledTimes(1);
    expect(onIncrement).not.toHaveBeenCalled();
  });

  it('is not purchasable when out of stock', () => {
    renderCard({ product: product({ offer: offer({ inStock: false, availableQty: 0 }) }), onAdd: vi.fn() });
    expect(screen.getByText('Out of stock')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /add tomato/i })).not.toBeInTheDocument();
    expect(screen.queryByText('18 min')).not.toBeInTheDocument();
  });

  it('says the product is not available nearby when no source can deliver', () => {
    renderCard({ product: product({ offer: null }) });
    expect(screen.getByText('Not available near you')).toBeInTheDocument();
  });

  it('asks for a location (and shows the list price) when no delivery point is set', async () => {
    const onRequestLocation = vi.fn();
    renderCard({ product: product({ offer: null }), onRequestLocation });
    expect(screen.getByTestId('price')).toHaveTextContent('₹30');
    await userEvent.click(screen.getByRole('button', { name: 'Set location' }));
    expect(onRequestLocation).toHaveBeenCalledTimes(1);
  });

  it('uses the Kannada name in Kannada', async () => {
    await act(async () => {
      await i18n.changeLanguage('kn');
    });
    renderCard();
    expect(screen.getByRole('article', { name: 'ಟೊಮೆಟೊ (ಸ್ಥಳೀಯ)' })).toBeInTheDocument();
    expect(screen.getByText('21% ರಿಯಾಯಿತಿ')).toBeInTheDocument();
  });
});
