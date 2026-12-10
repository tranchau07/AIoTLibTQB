'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { LogOut } from 'lucide-react';
import {
  Button,
  ErrorBanner,
  FormField,
  Input,
  PageHeader,
  Skeleton,
  StatusIndicator,
  useToast,
} from '@/components/ui/primitives';
import { useLogoutMutation, useMyInfoQuery } from '@/features/auth/queries';
import { useAuthStore } from '@/features/auth/store';
import {
  useChangePasswordMutation,
  useUpdateUserMutation,
} from '@/features/iam/queries';
import { useI18n } from '@/i18n';
import { ApiError } from '@/lib/http/error-mapper';

const MONITORING_PERMS = new Set([
  'READ_SENSOR_DATA',
  'READ_SENSOR_DETAIL',
  'VIEW_ZONE_SUMMARY',
  'VIEW_ANALYTICS',
]);
const ALERTS_PERMS = new Set([
  'VIEW_ALERTS',
  'ACKNOWLEDGE_ALERT',
  'MANAGE_ALERT_CONFIG',
]);
const OPERATIONS_PERMS = new Set([
  'MANAGE_ZONES',
  'MANAGE_DEVICES',
  'VIEW_DEVICE_STATUS',
  'WRITE_SENSOR_DATA',
  'GENERATE_REPORT',
]);
const ADMIN_PERMS = new Set(['MANAGE_USERS', 'MANAGE_ROLES']);

export default function ProfilePage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { t } = useI18n();
  const { pushToast } = useToast();

  const accessToken = useAuthStore((s) => s.accessToken);
  const refreshToken = useAuthStore((s) => s.refreshToken);
  const storeUser = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);
  const clearSession = useAuthStore((s) => s.clearSession);

  const myInfoQuery = useMyInfoQuery(true);
  const updateUserMutation = useUpdateUserMutation();
  const changePasswordMutation = useChangePasswordMutation();
  const logoutMutation = useLogoutMutation();

  const profile = myInfoQuery.data ?? storeUser;

  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [contactError, setContactError] = useState<string | null>(null);
  const hydratedProfileIdRef = useRef<string | null>(null);
  const contactDirtyRef = useRef(false);

  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);

  useEffect(() => {
    if (!profile) return;
    if (hydratedProfileIdRef.current === profile.id && contactDirtyRef.current) {
      return;
    }
    hydratedProfileIdRef.current = profile.id;
    contactDirtyRef.current = false;
    setPhone(profile.phone ?? '');
    setEmail(profile.email ?? '');
  }, [profile]);

  const uniquePermissions = useMemo(
    () =>
      Array.from(
        new Set(
          (profile?.roles ?? []).flatMap((r) =>
            (r.permissions ?? []).map((p) => p.name)
          )
        )
      ),
    [profile]
  );

  const groupedPermissions = useMemo(() => {
    const groups: {
      key: 'monitoring' | 'alerts' | 'operations' | 'admin' | 'other';
      label: string;
      items: string[];
    }[] = [
      { key: 'monitoring', label: t.profile.permissionGroups.monitoring, items: [] },
      { key: 'alerts', label: t.profile.permissionGroups.alerts, items: [] },
      { key: 'operations', label: t.profile.permissionGroups.operations, items: [] },
      { key: 'admin', label: t.profile.permissionGroups.admin, items: [] },
      { key: 'other', label: t.profile.permissionGroups.other, items: [] },
    ];

    for (const perm of uniquePermissions) {
      if (MONITORING_PERMS.has(perm)) groups[0].items.push(perm);
      else if (ALERTS_PERMS.has(perm)) groups[1].items.push(perm);
      else if (OPERATIONS_PERMS.has(perm)) groups[2].items.push(perm);
      else if (ADMIN_PERMS.has(perm)) groups[3].items.push(perm);
      else groups[4].items.push(perm);
    }

    return groups.filter((g) => g.items.length > 0);
  }, [uniquePermissions, t]);

  const handleUpdateContact = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!profile) return;

    setContactError(null);
    updateUserMutation.mutate(
      {
        id: profile.id,
        body: {
          phone: phone.trim(),
          email: email.trim(),
        },
      },
      {
        onSuccess: (updated) => {
          contactDirtyRef.current = false;
          setUser(updated);
          void myInfoQuery.refetch();
          pushToast({
            title: t.profile.contactSavedToast,
            message: '',
            variant: 'success',
          });
        },
        onError: (err) => {
          setContactError(err instanceof ApiError ? err.message : t.errors[9999]);
        },
      }
    );
  };

  const handleChangePassword = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setPasswordError(null);

    if (!oldPassword) {
      setPasswordError(t.profile.currentPasswordRequired);
      return;
    }
    if (!newPassword) {
      setPasswordError(t.errors[1010]);
      return;
    }
    if (newPassword.length < 8) {
      setPasswordError(t.errors[1003]);
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError(t.profile.confirmPasswordMismatch);
      return;
    }
    if (oldPassword === newPassword) {
      setPasswordError(t.errors[1012]);
      return;
    }

    changePasswordMutation.mutate(
      { oldPassword, newPassword },
      {
        onSuccess: () => {
          pushToast({
            title: t.profile.passwordChangedToast,
            message: '',
            variant: 'success',
          });
          logoutMutation.mutate(
            {
              token: accessToken ?? undefined,
              refreshToken: refreshToken ?? undefined,
            },
            {
              onSettled: () => {
                queryClient.clear();
                clearSession('logout');
                router.replace('/login');
              },
            }
          );
        },
        onError: (err) => {
          setPasswordError(
            err instanceof ApiError ? err.message : t.errors[9999]
          );
        },
      }
    );
  };

  const handleSignOut = () => {
    logoutMutation.mutate(
      {
        token: accessToken ?? undefined,
        refreshToken: refreshToken ?? undefined,
      },
      {
        onSettled: () => {
          queryClient.clear();
          clearSession('logout');
          router.replace('/login');
        },
      }
    );
  };

  if (myInfoQuery.isLoading && !profile) {
    return (
      <div className="mx-auto w-full max-w-[720px] space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (myInfoQuery.isError && !profile) {
    const errMsg =
      myInfoQuery.error instanceof ApiError
        ? myInfoQuery.error.message
        : t.errors[9999];
    return (
      <div className="mx-auto w-full max-w-[720px] space-y-4">
        <ErrorBanner
          message={errMsg}
          onRetry={() => void myInfoQuery.refetch()}
        />
      </div>
    );
  }

  if (!profile) return null;

  const isPasswordEditing = Boolean(
    oldPassword || newPassword || confirmPassword
  );

  return (
    <div className="mx-auto w-full max-w-[720px] space-y-4">

      <PageHeader
        title={t.profile.title}
        subtitle={profile.username}
        actions={
          <Button
            variant="danger"
            size="md"
            onClick={handleSignOut}
            disabled={logoutMutation.isPending}
          >
            <LogOut size={16} strokeWidth={1.5} aria-hidden="true" />
            <span>
              {logoutMutation.isPending
                ? t.profile.signingOut
                : t.profile.signOut}
            </span>
          </Button>
        }
      />

      <section className="rounded-surface border border-border-base bg-surface p-6 space-y-4">
        <h2 className="section-title">{t.profile.infoSection}</h2>

        <dl className="divide-y divide-border-base text-body">
          <div className="flex items-center justify-between gap-4 py-3">
            <dt className="text-ink-muted">{t.profile.username}</dt>
            <dd className="font-medium text-ink">{profile.username}</dd>
          </div>

          <div className="flex items-center justify-between gap-4 py-3">
            <dt className="text-ink-muted">{t.profile.userId}</dt>
            <dd className="font-mono text-caption text-ink-muted">
              {profile.id}
            </dd>
          </div>

          <div className="flex items-center justify-between gap-4 py-3">
            <dt className="text-ink-muted">{t.profile.accountStatus}</dt>
            <dd>
              <StatusIndicator
                tone={profile.active ? 'ok' : 'danger'}
                label={
                  profile.active
                    ? t.status.account.active
                    : t.status.account.locked
                }
              />
            </dd>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 py-3">
            <dt className="text-ink-muted">{t.profile.roles}</dt>
            <dd className="flex flex-wrap justify-end gap-1.5">
              {profile.roles && profile.roles.length > 0 ? (
                profile.roles.map((r) => (
                  <span
                    key={r.name}
                    className="rounded-badge border border-border-base bg-page px-2 py-0.5 font-mono text-caption text-ink"
                  >
                    {r.name}
                  </span>
                ))
              ) : (
                <span className="text-caption text-ink-muted">
                  {t.profile.noRoles}
                </span>
              )}
            </dd>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-3">
            <dt className="text-ink-muted">{t.profile.zones}</dt>
            <dd className="flex flex-wrap justify-end gap-1.5">
              {profile.assignedZones && profile.assignedZones.length > 0 ? (
                profile.assignedZones.map((zone) => (
                  <span
                    key={zone}
                    className="rounded-badge border border-border-base bg-page px-2 py-0.5 font-mono text-caption text-ink"
                  >
                    {zone}
                  </span>
                ))
              ) : (
                <span className="text-caption text-ink-muted">
                  {t.profile.allZones}
                </span>
              )}
            </dd>
          </div>
        </dl>
      </section>

      <section className="rounded-surface border border-border-base bg-surface p-6 space-y-4">
        <h2 className="section-title">{t.profile.permissionsSection}</h2>

        {groupedPermissions.length === 0 ? (
          <p className="text-body text-ink-muted">
            {t.profile.defaultPermissions}
          </p>
        ) : (
          <div className="space-y-4">
            {groupedPermissions.map((group) => (
              <div key={group.key} className="space-y-2">
                <h3 className="text-caption font-medium text-ink-muted">
                  {group.label}
                </h3>
                <div className="flex flex-wrap gap-1.5">
                  {group.items.map((perm) => (
                    <span
                      key={perm}
                      className="rounded-badge border border-border-base bg-page px-2 py-0.5 font-mono text-caption text-ink"
                    >
                      {perm}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="rounded-surface border border-border-base bg-surface p-6 space-y-4">
        <h2 className="section-title">{t.profile.contactSection}</h2>

        {contactError && <ErrorBanner message={contactError} />}

        <form onSubmit={handleUpdateContact} className="space-y-4">
          <FormField label={t.profile.email} htmlFor="profile-email">
            <Input
              id="profile-email"
              type="email"
              value={email}
              onChange={(e) => {
                contactDirtyRef.current = true;
                setEmail(e.target.value);
              }}
              placeholder="user@library.edu.vn"
            />
          </FormField>

          <FormField label={t.profile.phone} htmlFor="profile-phone">
            <Input
              id="profile-phone"
              type="tel"
              value={phone}
              onChange={(e) => {
                contactDirtyRef.current = true;
                setPhone(e.target.value);
              }}
              placeholder="0912345678"
            />
          </FormField>

          <div className="flex justify-end">
            <Button
              type="submit"
              variant={isPasswordEditing ? 'secondary' : 'primary'}
              size="md"
              disabled={updateUserMutation.isPending}
            >
              {updateUserMutation.isPending
                ? t.common.saving
                : t.profile.saveContact}
            </Button>
          </div>
        </form>
      </section>

      <section className="rounded-surface border border-border-base bg-surface p-6 space-y-4">
        <h2 className="section-title">{t.profile.passwordSection}</h2>

        {passwordError && <ErrorBanner message={passwordError} />}

        <form onSubmit={handleChangePassword} className="space-y-4">
          <FormField
            label={t.profile.currentPassword}
            htmlFor="profile-old-password"
            required
          >
            <Input
              id="profile-old-password"
              type="password"
              autoComplete="current-password"
              value={oldPassword}
              onChange={(e) => setOldPassword(e.target.value)}
              placeholder="••••••••"
            />
          </FormField>

          <FormField
            label={t.profile.newPassword}
            htmlFor="profile-new-password"
            required
          >
            <Input
              id="profile-new-password"
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="••••••••"
            />
          </FormField>

          <FormField
            label={t.profile.confirmPassword}
            htmlFor="profile-confirm-password"
            required
          >
            <Input
              id="profile-confirm-password"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="••••••••"
            />
          </FormField>

          <div className="flex justify-end">
            <Button
              type="submit"
              variant={isPasswordEditing ? 'primary' : 'secondary'}
              size="md"
              disabled={
                changePasswordMutation.isPending || logoutMutation.isPending
              }
            >
              {changePasswordMutation.isPending || logoutMutation.isPending
                ? t.profile.changingPassword
                : t.profile.changePassword}
            </Button>
          </div>
        </form>
      </section>
    </div>
  );
}
