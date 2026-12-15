import { createFileRoute } from '@tanstack/react-router';
import { AfterMoveIn } from '../features/home/components/AfterMoveIn';
import { FAQSection } from '../features/home/components/FAQSection';
import { HowItWorks } from '../features/home/components/HowItWorks';
import { LandlordInvite } from '../features/home/components/LandlordInvite';
import { PublicLayout } from '../shared/layout/PublicLayout';
import { Hero } from '../features/rooms/components/Hero';

export const Route = createFileRoute('/')({
  component: HomePage,
});

/**
 * Home: hero (search + map) → the real renting flow → what happens after move-in (the boarder
 * dashboard) → a pointer for landlords → plain answers.
 */
function HomePage() {
  return (
    <PublicLayout>
      <Hero />
      <HowItWorks />
      <AfterMoveIn />
      <LandlordInvite />
      <FAQSection />
    </PublicLayout>
  );
}
