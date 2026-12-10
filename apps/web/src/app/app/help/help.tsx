'use client';

import { Bell, Building2, Menu, Moon, Search, UserRound } from 'lucide-react';
import { canSearch } from '@/components/app-shell/global-search';
import { NAV_ITEMS, visibleNavItems } from '@/components/app-shell/nav-items';
import { activeMemberships } from '@/components/app-shell/tenant-switcher';
import { HelpCenter, type HelpQuestion, type HelpTip } from '@/components/help/help-center';
import { TextLink } from '@/components/text-link';
import { useAuth, useSession } from '@/lib/auth';

export function BusinessHelp() {
  const session = useSession();
  const { can } = useAuth();
  const inBusiness = Boolean(session.tenant);
  const pages = inBusiness ? visibleNavItems(NAV_ITEMS, session) : [];

  const tips: HelpTip[] = [
    ...(inBusiness && canSearch(can)
      ? [
          {
            icon: Search,
            title: 'Search',
            body: 'Use the search box at the top of the page, or press Ctrl K (⌘ K on a Mac). Type at least two letters to find bookings, customers, and units.',
          },
        ]
      : []),
    {
      icon: Menu,
      title: 'The menu',
      body: 'Pages are grouped under Operations, Catalog, Money, Setup, and Business. On a small screen, open the menu with the button at the top left.',
    },
    {
      icon: UserRound,
      title: 'Your account',
      body: 'Your picture and name at the top right open your account menu: My Profile, Help Center, and Logout.',
    },
    ...(activeMemberships(session).length > 1
      ? [
          {
            icon: Building2,
            title: 'Switching business',
            body: 'You belong to more than one business. Choose another from your account menu at the top right.',
          },
        ]
      : []),
    ...(inBusiness && can('tenant.read')
      ? [
          {
            icon: Bell,
            title: 'Notifications',
            body: 'The bell at the top right shows messages for you about this business.',
          },
        ]
      : []),
    {
      icon: Moon,
      title: 'Light and dark',
      body: 'The sun and moon button at the top right switches between a light and a dark screen.',
    },
  ];

  const questions: HelpQuestion[] = [
    {
      question: 'How do I change my name or my password?',
      answer: (
        <>
          Change your name on <TextLink href="/app/profile">My Profile</TextLink>. Your password,
          and the devices you are signed in on, are on the{' '}
          <TextLink href="/app/security">Security</TextLink> page.
        </>
      ),
    },
    {
      question: 'I did not get the email to confirm my address.',
      answer: (
        <>
          Open <TextLink href="/app/profile">My Profile</TextLink> and choose Resend confirmation
          email. If it still does not arrive, check your spam or junk folder.
        </>
      ),
    },
    {
      question: 'Why can I not see some pages?',
      answer:
        'What you can see and do depends on your roles. A business owner or administrator can change them on the Team and Roles pages.',
    },
    ...(inBusiness && can('bookings.create')
      ? [
          {
            question: 'How do I take a booking for someone at the counter?',
            answer: (
              <>
                Open <TextLink href="/app/bookings/new">New booking</TextLink>, choose the customer,
                what they are renting, and when. The price is worked out from your rates and pricing
                rules before you save it.
              </>
            ),
          },
        ]
      : []),
    ...(inBusiness && can('members.invite')
      ? [
          {
            question: 'How do I add someone to the team?',
            answer: (
              <>
                On the <TextLink href="/app/team">Team</TextLink> page, invite them by email and
                choose their role. They get an email with a link to join, which works for 7 days.
              </>
            ),
          },
        ]
      : []),
    ...(inBusiness && can('settings.read')
      ? [
          {
            question: 'Where do I set opening hours and holidays?',
            answer: (
              <>
                On <TextLink href="/app/settings">Settings</TextLink>, together with your business
                profile, regional and tax settings, and policies.
              </>
            ),
          },
          {
            question: 'How do customers book online?',
            answer: (
              <>
                Your business has a public site where customers see what you rent out, book, and
                follow their bookings. Set it up on the{' '}
                <TextLink href="/app/storefront">Public site</TextLink> page.
              </>
            ),
          },
        ]
      : []),
  ];

  return <HelpCenter tips={tips} pages={pages} questions={questions} />;
}
