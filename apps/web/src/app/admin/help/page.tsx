import { Menu, Moon, UserRound } from 'lucide-react';
import type { Metadata } from 'next';
import { ADMIN_NAV_ITEMS, ADMIN_ROOT } from '@/components/admin-shell/admin-nav-items';
import { HelpCenter, type HelpQuestion, type HelpTip } from '@/components/help/help-center';
import { PageHeader } from '@/components/page-header';
import { TextLink } from '@/components/text-link';

export const metadata: Metadata = { title: 'Help Center' };

const TIPS: HelpTip[] = [
  {
    icon: Menu,
    title: 'The menu',
    body: 'Every platform page is in the menu on the left. On a small screen, open it with the button at the top left.',
  },
  {
    icon: UserRound,
    title: 'Your account',
    body: 'Your picture and name at the top right open My Profile, platform Settings, this Help Center, and Logout.',
  },
  {
    icon: Moon,
    title: 'Light and dark',
    body: 'The sun and moon button at the top right switches between a light and a dark screen.',
  },
];

const QUESTIONS: HelpQuestion[] = [
  {
    question: 'How do I approve a new business?',
    answer: (
      <>
        Open <TextLink href="/admin/tenants">Tenants</TextLink>, choose the business that is pending
        approval, and use Approve. Whether new businesses wait for approval at all is set in{' '}
        <TextLink href="/admin/settings">Settings</TextLink>.
      </>
    ),
  },
  {
    question: 'How do I suspend or archive a business?',
    answer: (
      <>
        Open the business from <TextLink href="/admin/tenants">Tenants</TextLink>. Suspending asks
        for a reason, which the business&rsquo;s owners are told, and its members lose access at
        once.
      </>
    ),
  },
  {
    question: 'Where are the trial plan, invoice due days, and tax rate set?',
    answer: (
      <>
        In <TextLink href="/admin/settings">Settings</TextLink>, which apply to every business on
        RentFlow.
      </>
    ),
  },
  {
    question: 'How do I change my name or my password?',
    answer: (
      <>
        On <TextLink href="/admin/profile">My Profile</TextLink>, which also lists the devices you
        are signed in on.
      </>
    ),
  },
  {
    question: 'Where can I see who changed what?',
    answer: (
      <>
        The <TextLink href="/admin/audit">Audit log</TextLink> records sign-ins and changes across
        every business and the platform.
      </>
    ),
  },
];

export default function AdminHelpPage() {
  return (
    <>
      <PageHeader
        root={ADMIN_ROOT}
        title="Help Center"
        description="How to find your way around platform administration, and answers to common questions."
      />
      <HelpCenter tips={TIPS} pages={ADMIN_NAV_ITEMS} questions={QUESTIONS} />
    </>
  );
}
