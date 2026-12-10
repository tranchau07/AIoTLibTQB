'use client';

import React, { useMemo, useState } from 'react';
import { UserPlus } from 'lucide-react';
import {
  Button,
  EmptyState,
  ErrorBanner,
  ForbiddenState,
  FormField,
  Input,
  ModalDialog,
  PageHeader,
  PaginationBar,
  RowActionMenu,
  Select,
  Skeleton,
  StatusIndicator,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  TableScroll,
  TableSurface,
  useToast,
} from '@/components/ui/primitives';
import { useAuthStore } from '@/features/auth/store';
import {
  useCreateUserMutation,
  useDeleteUserMutation,
  useRolesQuery,
  useToggleUserStatusMutation,
  useUpdateUserMutation,
  useUsersQuery,
} from '@/features/iam/queries';
import { useZonesQuery } from '@/features/zones/queries';
import { useI18n } from '@/i18n';
import { MISSING_METRIC_PLACEHOLDER } from '@/lib/format/metrics';
import { ApiError, getFriendlyErrorMessage } from '@/lib/http/error-mapper';
import type { UserResponse } from '@/types/api';

function parseZonesInput(raw: string): string[] {
  return raw
    .split(',')
    .map((z) => z.trim())
    .filter(Boolean);
}

function isAdminRoleList(roleNames: string[]): boolean {
  return roleNames.some((r) => r === 'ADMIN' || r === 'ROLE_ADMIN');
}

function toggleZoneInText(raw: string, zoneId: string): string {
  const current = parseZonesInput(raw);
  const next = current.includes(zoneId)
    ? current.filter((z) => z !== zoneId)
    : [...current, zoneId];
  return next.join(', ');
}

export default function AdminUsersPage() {
  const capabilities = useAuthStore((s) => s.capabilities);
  const currentUser = useAuthStore((s) => s.user);
  const { t, locale } = useI18n();
  const { pushToast } = useToast();

  const [page, setPage] = useState(0);
  const pageSize = 10;
  const [searchText, setSearchText] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'LOCKED'>(
    'ALL'
  );

  const usersQuery = useUsersQuery(
    { page, size: pageSize },
    capabilities.canManageUsers
  );
  const rolesQuery = useRolesQuery(
    capabilities.canManageRoles || capabilities.canManageUsers
  );
  const zonesQuery = useZonesQuery(capabilities.canManageUsers);
  const zoneOptions = (zonesQuery.data ?? []).map((z) => ({
    id: z.id,
    label: `${z.id} · ${z.name}`,
  }));

  const createUserMutation = useCreateUserMutation();
  const updateUserMutation = useUpdateUserMutation();
  const toggleStatusMutation = useToggleUserStatusMutation();
  const deleteUserMutation = useDeleteUserMutation();

  const [createOpen, setCreateOpen] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newRoles, setNewRoles] = useState<string[]>([]);
  const [newZonesText, setNewZonesText] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);

  const [editingUser, setEditingUser] = useState<UserResponse | null>(null);
  const [editPassword, setEditPassword] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editRoles, setEditRoles] = useState<string[]>([]);
  const [editZonesText, setEditZonesText] = useState('');
  const [editError, setEditError] = useState<string | null>(null);

  const [deletingUser, setDeletingUser] = useState<UserResponse | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const pageData = usersQuery.data;
  const users = useMemo(() => pageData?.content ?? [], [pageData?.content]);

  const filteredUsers = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'ALL') {
        const hasRole = (u.roles ?? []).some((r) => r.name === roleFilter);
        if (!hasRole) return false;
      }
      if (statusFilter === 'ACTIVE' && !u.active) return false;
      if (statusFilter === 'LOCKED' && u.active) return false;
      if (!q) return true;
      return (
        u.username.toLowerCase().includes(q) ||
        u.id.toLowerCase().includes(q) ||
        (u.email ?? '').toLowerCase().includes(q) ||
        (u.phone ?? '').toLowerCase().includes(q)
      );
    });
  }, [users, searchText, roleFilter, statusFilter]);

  if (!capabilities.canManageUsers) {
    return (
      <div className="page">
        <ForbiddenState />
      </div>
    );
  }

  const availableRoles = rolesQuery.data ?? [];

  const toggleRoleInList = (list: string[], roleName: string): string[] =>
    list.includes(roleName)
      ? list.filter((r) => r !== roleName)
      : [...list, roleName];

  const handleOpenCreate = () => {
    setNewUsername('');
    setNewPassword('');
    setNewEmail('');
    setNewPhone('');
    setNewRoles([]);
    setNewZonesText('');
    setCreateError(null);
    setCreateOpen(true);
  };

  const handleCreateSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setCreateError(null);

    const trimmedUsername = newUsername.trim();
    if (trimmedUsername.length < 6) {
      setCreateError(t.errors[1002]);
      return;
    }
    if (newPassword.length < 8) {
      setCreateError(t.errors[1003]);
      return;
    }

    createUserMutation.mutate(
      {
        username: trimmedUsername,
        password: newPassword,
        email: newEmail.trim() || undefined,
        phone: newPhone.trim() || undefined,
        roles: newRoles,
        assignedZones: parseZonesInput(newZonesText),
      },
      {
        onSuccess: (created) => {
          setCreateOpen(false);
          pushToast({
            title: t.users.createdToast,
            message: created.username,
            variant: 'success',
          });
        },
        onError: (err) => {
          setCreateError(
            err instanceof ApiError
              ? getFriendlyErrorMessage(err.code, err.httpStatus, locale)
              : t.errors[9999]
          );
        },
      }
    );
  };

  const handleOpenEdit = (u: UserResponse) => {
    setEditingUser(u);
    setEditPassword('');
    setEditEmail(u.email ?? '');
    setEditPhone(u.phone ?? '');
    setEditRoles((u.roles ?? []).map((r) => r.name));
    setEditZonesText((u.assignedZones ?? []).join(', '));
    setEditError(null);
  };

  const handleEditSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!editingUser) return;
    setEditError(null);

    if (editPassword && editPassword.length < 8) {
      setEditError(t.errors[1003]);
      return;
    }

    updateUserMutation.mutate(
      {
        id: editingUser.id,
        body: {
          password: editPassword ? editPassword : undefined,
          email: editEmail.trim(),
          phone: editPhone.trim(),
          roles: editRoles,
          assignedZones: parseZonesInput(editZonesText),
        },
      },
      {
        onSuccess: (updated) => {
          setEditingUser(null);
          pushToast({
            title: t.users.updatedToast,
            message: updated.username,
            variant: 'success',
          });
        },
        onError: (err) => {
          setEditError(
            err instanceof ApiError
              ? getFriendlyErrorMessage(err.code, err.httpStatus, locale)
              : t.errors[9999]
          );
        },
      }
    );
  };

  const isSelfUser = (u: UserResponse): boolean =>
    Boolean(
      currentUser &&
        (u.id === currentUser.id || u.username === currentUser.username)
    );

  const handleToggleActive = (u: UserResponse) => {
    if (isSelfUser(u)) return;
    toggleStatusMutation.mutate(
      { id: u.id, active: !u.active },
      {
        onSuccess: (updated) => {
          pushToast({
            title: updated.active
              ? t.users.unlockedToast
              : t.users.lockedToast,
            message: updated.username,
            variant: updated.active ? 'success' : 'warning',
          });
        },
        onError: (err) => {
          pushToast({
            title: t.alerts.actionFailedTitle,
            message:
              err instanceof ApiError
                ? getFriendlyErrorMessage(err.code, err.httpStatus, locale)
                : t.errors[9999],
            variant: 'danger',
          });
        },
      }
    );
  };

  const handleConfirmDelete = () => {
    if (!deletingUser || isSelfUser(deletingUser)) return;
    const targetName = deletingUser.username;
    setDeleteError(null);
    deleteUserMutation.mutate(deletingUser.id, {
      onSuccess: () => {
        setDeletingUser(null);
        setDeleteError(null);
        pushToast({
          title: t.users.deletedToast,
          message: targetName,
          variant: 'info',
        });
      },
      onError: (err) => {
        const msg =
          err instanceof ApiError
            ? getFriendlyErrorMessage(err.code, err.httpStatus, locale)
            : t.errors[9999];
        setDeleteError(msg);
        pushToast({
          title: t.alerts.actionFailedTitle,
          message: msg,
          variant: 'danger',
        });
      },
    });
  };

  return (
    <div className="page">

      <PageHeader
        title={t.users.title}
        actions={
          <Button variant="primary" size="md" onClick={handleOpenCreate}>
            <UserPlus size={16} strokeWidth={1.5} aria-hidden="true" />
            <span>{t.users.addUser}</span>
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Input
          type="search"
          aria-label={t.users.searchPlaceholder}
          placeholder={t.users.searchPlaceholder}
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
        />
        <Select
          aria-label={t.users.filterRole}
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
        >
          <option value="ALL">
            {t.users.filterRole}: {t.common.all}
          </option>
          {availableRoles.map((r) => (
            <option key={r.name} value={r.name}>
              {r.name}
            </option>
          ))}
        </Select>
        <Select
          aria-label={t.users.filterStatus}
          value={statusFilter}
          onChange={(e) =>
            setStatusFilter(e.target.value as 'ALL' | 'ACTIVE' | 'LOCKED')
          }
        >
          <option value="ALL">
            {t.users.filterStatus}: {t.common.all}
          </option>
          <option value="ACTIVE">{t.status.account.active}</option>
          <option value="LOCKED">{t.status.account.locked}</option>
        </Select>
      </div>

      {usersQuery.isLoading ? (
        <div className="space-y-3 rounded-surface border border-border-base bg-surface p-4">
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : usersQuery.isError ? (
        <ErrorBanner
          message={
            usersQuery.error instanceof ApiError
              ? getFriendlyErrorMessage(
                  usersQuery.error.code,
                  usersQuery.error.httpStatus,
                  locale
                )
              : t.errors[9999]
          }
          onRetry={() => void usersQuery.refetch()}
        />
      ) : filteredUsers.length === 0 ? (
        <EmptyState
          title={t.users.emptyTitle}
          description={t.users.emptyDesc}
          actionLabel={users.length === 0 ? t.users.addUser : undefined}
          onAction={users.length === 0 ? handleOpenCreate : undefined}
        />
      ) : (
        <TableSurface>
          <TableScroll>
            <Table>
              <TableHead>
                <TableRow>
                  <TableHeaderCell>{t.users.columns.account}</TableHeaderCell>
                  <TableHeaderCell>{t.users.columns.contact}</TableHeaderCell>
                  <TableHeaderCell>{t.users.columns.roles}</TableHeaderCell>
                  <TableHeaderCell>{t.users.columns.zones}</TableHeaderCell>
                  <TableHeaderCell>{t.users.columns.status}</TableHeaderCell>
                  <TableHeaderCell align="right">
                    {t.users.columns.actions}
                  </TableHeaderCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {filteredUsers.map((u) => {
                  const selfAccount = isSelfUser(u);
                  return (
                  <TableRow key={u.id}>
                    <TableCell>
                      <div className="font-medium text-ink">{u.username}</div>
                      <div className="font-mono text-caption text-ink-muted">
                        {u.id}
                      </div>
                    </TableCell>

                    <TableCell>
                      <div className="text-body text-ink">
                        {u.email || MISSING_METRIC_PLACEHOLDER}
                      </div>
                      <div className="text-caption text-ink-muted">
                        {u.phone || MISSING_METRIC_PLACEHOLDER}
                      </div>
                    </TableCell>

                    <TableCell>
                      <div className="flex flex-wrap gap-1.5">
                        {(u.roles ?? []).map((r) => (
                          <span
                            key={r.name}
                            className="rounded-badge border border-border-base bg-page px-2 py-0.5 font-mono text-caption text-ink"
                          >
                            {r.name}
                          </span>
                        ))}
                      </div>
                    </TableCell>

                    <TableCell>
                      <div className="flex flex-wrap gap-1.5">
                        {u.assignedZones && u.assignedZones.length > 0 ? (
                          u.assignedZones.map((zone) => (
                            <span
                              key={zone}
                              className="rounded-badge border border-border-base bg-page px-2 py-0.5 font-mono text-caption text-ink"
                            >
                              {zone}
                            </span>
                          ))
                        ) : isAdminRoleList(
                            (u.roles ?? []).map((r) => r.name)
                          ) ? (
                          <span className="rounded-badge bg-primary-soft px-2 py-0.5 text-caption font-medium text-primary">
                            {t.users.allLibrary}
                          </span>
                        ) : (
                          <span
                            data-testid={`user-empty-zones-warn-${u.username}`}
                            className="rounded-badge bg-status-warn-bg px-2 py-0.5 text-caption font-medium text-status-warn"
                          >
                            {t.users.unassignedZone}
                          </span>
                        )}
                      </div>
                    </TableCell>

                    <TableCell nowrap>
                      <StatusIndicator
                        tone={u.active ? 'ok' : 'danger'}
                        label={
                          u.active
                            ? t.status.account.active
                            : t.status.account.locked
                        }
                      />
                    </TableCell>

                    <TableCell align="right" nowrap>
                      <div className="inline-flex items-center justify-end gap-2">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => handleOpenEdit(u)}
                        >
                          {t.common.edit}
                        </Button>
                        <RowActionMenu
                          testId={`users-menu-${u.id}`}
                          items={[
                            {
                              key: 'edit',
                              label: t.common.edit,
                              onClick: () => handleOpenEdit(u),
                            },
                            {
                              key: 'toggle-status',
                              label: u.active
                                ? t.users.lockAccount
                                : t.users.unlockAccount,
                              disabled:
                                selfAccount || toggleStatusMutation.isPending,
                              onClick: () => handleToggleActive(u),
                            },
                            {
                              key: 'delete',
                              label: t.common.delete,
                              danger: true,
                              disabled: selfAccount,
                              onClick: () => {
                                setDeleteError(null);
                                setDeletingUser(u);
                              },
                            },
                          ]}
                        />
                      </div>
                    </TableCell>
                  </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableScroll>

          <PaginationBar
            page={pageData?.page ?? page}
            totalPages={pageData?.totalPages ?? 1}
            totalElements={pageData?.totalElements ?? users.length}
            onPageChange={setPage}
          />
        </TableSurface>
      )}

      <ModalDialog
        open={createOpen}
        title={t.users.createTitle}
        onClose={() => setCreateOpen(false)}
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4">
          {createError && <ErrorBanner message={createError} />}

          <FormField
            label={t.users.form.username}
            htmlFor="create-username"
            required
          >
            <Input
              id="create-username"
              type="text"
              autoComplete="off"
              value={newUsername}
              onChange={(e) => setNewUsername(e.target.value)}
              placeholder="nguyen_van_a"
            />
          </FormField>

          <FormField
            label={t.users.form.password}
            htmlFor="create-password"
            required
          >
            <Input
              id="create-password"
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="••••••••"
            />
          </FormField>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label={t.users.form.email} htmlFor="create-email">
              <Input
                id="create-email"
                type="email"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="user@library.edu.vn"
              />
            </FormField>

            <FormField label={t.users.form.phone} htmlFor="create-phone">
              <Input
                id="create-phone"
                type="tel"
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
                placeholder="0912345678"
              />
            </FormField>
          </div>

          <div className="space-y-2">
            <span className="block text-caption font-medium text-ink">
              {t.users.form.roles}
            </span>
            <div className="flex flex-wrap gap-2">
              {availableRoles.map((r) => (
                <label
                  key={r.name}
                  className="inline-flex h-8 cursor-pointer items-center gap-2 rounded-control border border-border-base bg-page px-2.5 text-caption text-ink hover:border-border-input"
                >
                  <input
                    type="checkbox"
                    checked={newRoles.includes(r.name)}
                    onChange={() =>
                      setNewRoles((prev) => toggleRoleInList(prev, r.name))
                    }
                    className="h-4 w-4 rounded-badge border-border-input accent-primary"
                  />
                  <span className="font-mono font-medium">{r.name}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="create-zones"
                className="block text-caption font-medium text-ink"
              >
                {t.users.form.zones}
              </label>
              <button
                type="button"
                onClick={() =>
                  setNewZonesText(zoneOptions.map((z) => z.id).join(', '))
                }
                className="text-caption font-medium text-primary hover:underline"
              >
                {t.users.form.selectAllZones}
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {zoneOptions.map((z) => {
                const selected = parseZonesInput(newZonesText).includes(z.id);
                return (
                  <button
                    key={z.id}
                    type="button"
                    data-testid={`create-zone-chip-${z.id}`}
                    onClick={() =>
                      setNewZonesText((prev) => toggleZoneInText(prev, z.id))
                    }
                    className={`h-8 rounded-control border px-2.5 text-caption font-medium transition-colors ${
                      selected
                        ? 'border-primary bg-primary-soft text-primary'
                        : 'border-border-input bg-surface text-ink-muted hover:bg-page hover:text-ink'
                    }`}
                  >
                    {z.label}
                  </button>
                );
              })}
            </div>
            <Input
              id="create-zones"
              type="text"
              placeholder="ZONE_A, ZONE_B"
              value={newZonesText}
              onChange={(e) => setNewZonesText(e.target.value)}
              className="font-mono"
            />
            {newRoles.length > 0 &&
              !isAdminRoleList(newRoles) &&
              parseZonesInput(newZonesText).length === 0 && (
                <p className="rounded-control border border-status-warn/40 bg-status-warn-bg px-3 py-2 text-caption text-status-warn">
                  {t.users.zoneScopedEmptyWarning}
                </p>
              )}
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-border-base pt-4">
            <Button
              variant="secondary"
              size="md"
              onClick={() => setCreateOpen(false)}
            >
              {t.common.cancel}
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="md"
              disabled={createUserMutation.isPending}
            >
              {createUserMutation.isPending
                ? t.users.creating
                : t.users.createSubmit}
            </Button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={Boolean(editingUser)}
        title={t.users.editTitle(editingUser?.username ?? '')}
        onClose={() => setEditingUser(null)}
      >
        <form onSubmit={handleEditSubmit} className="space-y-4">
          {editError && <ErrorBanner message={editError} />}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label={t.users.form.email} htmlFor="edit-email">
              <Input
                id="edit-email"
                type="email"
                value={editEmail}
                onChange={(e) => setEditEmail(e.target.value)}
                placeholder="user@library.edu.vn"
              />
            </FormField>

            <FormField label={t.users.form.phone} htmlFor="edit-phone">
              <Input
                id="edit-phone"
                type="tel"
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
                placeholder="0912345678"
              />
            </FormField>
          </div>

          <FormField label={t.users.form.newPassword} htmlFor="edit-password">
            <Input
              id="edit-password"
              type="password"
              autoComplete="new-password"
              value={editPassword}
              onChange={(e) => setEditPassword(e.target.value)}
              placeholder="••••••••"
            />
          </FormField>

          <div className="space-y-2">
            <span className="block text-caption font-medium text-ink">
              {t.users.form.roles}
            </span>
            <div className="flex flex-wrap gap-2">
              {availableRoles.map((r) => (
                <label
                  key={r.name}
                  className="inline-flex h-8 cursor-pointer items-center gap-2 rounded-control border border-border-base bg-page px-2.5 text-caption text-ink hover:border-border-input"
                >
                  <input
                    type="checkbox"
                    checked={editRoles.includes(r.name)}
                    onChange={() =>
                      setEditRoles((prev) => toggleRoleInList(prev, r.name))
                    }
                    className="h-4 w-4 rounded-badge border-border-input accent-primary"
                  />
                  <span className="font-mono font-medium">{r.name}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="edit-zones"
                className="block text-caption font-medium text-ink"
              >
                {t.users.form.zones}
              </label>
              <button
                type="button"
                onClick={() =>
                  setEditZonesText(zoneOptions.map((z) => z.id).join(', '))
                }
                className="text-caption font-medium text-primary hover:underline"
              >
                {t.users.form.selectAllZones}
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {zoneOptions.map((z) => {
                const selected = parseZonesInput(editZonesText).includes(z.id);
                return (
                  <button
                    key={z.id}
                    type="button"
                    data-testid={`edit-zone-chip-${z.id}`}
                    onClick={() =>
                      setEditZonesText((prev) => toggleZoneInText(prev, z.id))
                    }
                    className={`h-8 rounded-control border px-2.5 text-caption font-medium transition-colors ${
                      selected
                        ? 'border-primary bg-primary-soft text-primary'
                        : 'border-border-input bg-surface text-ink-muted hover:bg-page hover:text-ink'
                    }`}
                  >
                    {z.label}
                  </button>
                );
              })}
            </div>
            <Input
              id="edit-zones"
              type="text"
              placeholder="ZONE_A, ZONE_B"
              value={editZonesText}
              onChange={(e) => setEditZonesText(e.target.value)}
              className="font-mono"
            />
            {editRoles.length > 0 &&
              !isAdminRoleList(editRoles) &&
              parseZonesInput(editZonesText).length === 0 && (
                <p className="rounded-control border border-status-warn/40 bg-status-warn-bg px-3 py-2 text-caption text-status-warn">
                  {t.users.zoneScopedEmptyWarning}
                </p>
              )}
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-border-base pt-4">
            <Button
              variant="secondary"
              size="md"
              onClick={() => setEditingUser(null)}
            >
              {t.common.cancel}
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="md"
              disabled={updateUserMutation.isPending}
            >
              {updateUserMutation.isPending ? t.common.saving : t.common.save}
            </Button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={Boolean(deletingUser)}
        title={t.users.deleteTitle(deletingUser?.username ?? '')}
        description={t.users.deleteConfirm(deletingUser?.username ?? '')}
        onClose={() => {
          setDeletingUser(null);
          setDeleteError(null);
        }}
      >
        <div className="space-y-4">
          <p className="text-body text-ink-muted">{t.users.deleteWarning}</p>
          {deleteError && <ErrorBanner message={deleteError} />}

          <div className="flex items-center justify-end gap-2 border-t border-border-base pt-4">
            <Button
              variant="secondary"
              size="md"
              onClick={() => {
                setDeletingUser(null);
                setDeleteError(null);
              }}
            >
              {t.common.cancel}
            </Button>
            <Button
              variant="dangerSolid"
              size="md"
              onClick={handleConfirmDelete}
              disabled={deleteUserMutation.isPending}
            >
              {deleteUserMutation.isPending
                ? t.common.deleting
                : t.common.confirmDelete}
            </Button>
          </div>
        </div>
      </ModalDialog>
    </div>
  );
}
