'use client';

import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@rentflow/ui';
import { Detail, DetailList } from '@/components/detail-list';
import { PageHeader } from '@/components/page-header';
import { useSession } from '@/lib/auth';
import { VerifyEmailBanner } from './verify-email-banner';

export function Overview() {
  const { user, tenant, roles, permissions } = useSession();

  return (
    <>
      <PageHeader
        breadcrumb={false}
        title={`Welcome, ${user.firstName}`}
        description="Your business and your access at a glance."
      />

      {!user.emailVerified && <VerifyEmailBanner email={user.email} />}

      <div className="grid gap-6 md:grid-cols-2">
        {tenant && (
          <Card>
            <CardHeader>
              <CardTitle>Business</CardTitle>
              <CardDescription>The business this session is working in.</CardDescription>
            </CardHeader>
            <CardContent>
              <DetailList>
                <Detail label="Name">{tenant.name}</Detail>
                <Detail label="Public address">/{tenant.slug}</Detail>
                <Detail label="Currency">{tenant.currency}</Detail>
                <Detail label="Time zone">{tenant.timezone}</Detail>
              </DetailList>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle>Your access</CardTitle>
            <CardDescription>What your roles let you do in this business.</CardDescription>
          </CardHeader>
          <CardContent>
            <DetailList>
              <Detail label="Roles">
                {roles.length > 0 ? (
                  <span className="flex flex-wrap justify-end gap-1.5">
                    {roles.map((role) => (
                      <Badge key={role.id} variant="info">
                        {role.name}
                      </Badge>
                    ))}
                  </span>
                ) : (
                  'None'
                )}
              </Detail>
              <Detail label="Permissions">
                {permissions.length} {permissions.length === 1 ? 'permission' : 'permissions'}
              </Detail>
            </DetailList>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
