import { render, waitFor } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import { vi } from 'vitest';
import SEOHead from '../../components/common/SEOHead';

vi.mock('../../lib/serviceUrl', () => ({
  SERVICE_BASE_URL: 'https://disability-integrated-care.web.app',
}));

test('uses the integrated-care Open Graph image and large-card metadata', async () => {
  render(
    <HelmetProvider>
      <SEOHead title="장애인 통합돌봄" description="통합돌봄 기록" path="/" isHome />
    </HelmetProvider>,
  );

  await waitFor(() => {
    expect(document.querySelector('meta[property="og:image"]')).toHaveAttribute(
      'content',
      'https://disability-integrated-care.web.app/og-image.png',
    );
  });
  expect(document.querySelector('meta[property="og:image:width"]')).toHaveAttribute('content', '1200');
  expect(document.querySelector('meta[property="og:image:height"]')).toHaveAttribute('content', '630');
  expect(document.querySelector('meta[name="twitter:card"]')).toHaveAttribute('content', 'summary_large_image');
  expect(document.querySelector('meta[name="twitter:image"]')).toHaveAttribute(
    'content',
    'https://disability-integrated-care.web.app/og-image.png',
  );
});
