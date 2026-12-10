'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Key, ShieldPlus } from 'lucide-react';
import {
  Button,
  EmptyState,
  ErrorBanner,
  ForbiddenState,
  FormField,
  Input,
  ModalDialog,
  PageHeader,
  RowActionMenu,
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
import { iamApi } from '@/features/iam/api';
import {
  iamKeys,
  useCreatePermissionMutation,
  useDeletePermissionMutation,
  useDeleteRoleMutation,
  usePermissionsQuery,
  useRolesQuery,
  useSaveRoleMutation,
} from '@/features/iam/queries';
import { useI18n } from '@/i18n';
import { ApiError, getFriendlyErrorMessage } from '@/lib/http/error-mapper';

const SYSTEM_ROLES = new Set([
  'ADMIN',
  'LIBRARIAN',
  'ZONE_MANAGER',
  'MAINTENANCE',
  'VIEWER',
  'USER',
  'DEVICE',
]);

const ADMIN_LOCKED_PERMISSIONS = new Set(['MANAGE_ROLES', 'MANAGE_USERS']);

function samePermissionSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  if (setA.size !== b.length) return false;
  for (const item of b) {
    if (!setA.has(item)) return false;
  }
  return true;
}

export default function AdminRolesPage() {
  const capabilities = useAuthStore((s) => s.capabilities);
  const queryClient = useQueryClient();
  const { t, locale } = useI18n();
  const { pushToast } = useToast();

  const rolesQuery = useRolesQuery(capabilities.canManageRoles);
  const permissionsQuery = usePermissionsQuery(capabilities.canManageRoles);

  const saveRoleMutation = useSaveRoleMutation();
  const deleteRoleMutation = useDeleteRoleMutation();
  const createPermissionMutation = useCreatePermissionMutation();
  const deletePermissionMutation = useDeletePermissionMutation();

  const [matrix, setMatrix] = useState<Record<string, string[]>>({});
  const preservedEditsRef = useRef<Record<string, string[]>>({});
  const [isSavingBatch, setIsSavingBatch] = useState(false);

  const [createRoleOpen, setCreateRoleOpen] = useState(false);
  const [newRoleName, setNewRoleName] = useState('');
  const [newRoleDesc, setNewRoleDesc] = useState('');
  const [createRoleError, setCreateRoleError] = useState<string | null>(null);

  const [createPermOpen, setCreatePermOpen] = useState(false);
  const [newPermName, setNewPermName] = useState('');
  const [newPermDesc, setNewPermDesc] = useState('');
  const [createPermError, setCreatePermError] = useState<string | null>(null);

  const [deletingRoleName, setDeletingRoleName] = useState<string | null>(null);
  const [deleteRoleError, setDeleteRoleError] = useState<string | null>(null);
  const [deletingPermName, setDeletingPermName] = useState<string | null>(null);
  const [deletePermError, setDeletePermError] = useState<string | null>(null);

  useEffect(() => {
    if (rolesQuery.data) {
      const next: Record<string, string[]> = {};
      for (const r of rolesQuery.data) {
        const preserved = preservedEditsRef.current[r.name];
        next[r.name] = preserved ?? (r.permissions ?? []).map((p) => p.name);
      }
      preservedEditsRef.current = {};
      setMatrix(next);
    }
  }, [rolesQuery.data]);

  const roles = useMemo(() => rolesQuery.data ?? [], [rolesQuery.data]);
  const permissions = permissionsQuery.data ?? [];

  const dirtyRoleNames = useMemo(() => {
    const dirty: string[] = [];
    for (const role of roles) {
      const baseline = (role.permissions ?? []).map((p) => p.name);
      const current = matrix[role.name] ?? baseline;
      if (!samePermissionSet(baseline, current)) {
        dirty.push(role.name);
      }
    }
    return dirty;
  }, [roles, matrix]);

  useEffect(() => {
    if (dirtyRoleNames.length === 0) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [dirtyRoleNames.length]);

  if (!capabilities.canManageRoles) {
    return (
      <div className="page">
        <ForbiddenState />
      </div>
    );
  }

  const handleToggleCell = (roleName: string, permName: string) => {
    if (roleName === 'ADMIN' && ADMIN_LOCKED_PERMISSIONS.has(permName)) {
      return;
    }
    setMatrix((prev) => {
      const current = prev[roleName] ?? [];
      const updated = current.includes(permName)
        ? current.filter((p) => p !== permName)
        : [...current, permName];
      return { ...prev, [roleName]: updated };
    });
  };

  const handleDiscardChanges = () => {
    preservedEditsRef.current = {};
    const reset: Record<string, string[]> = {};
    for (const r of roles) {
      reset[r.name] = (r.permissions ?? []).map((p) => p.name);
    }
    setMatrix(reset);
  };

  const handleSaveAllChanges = async () => {
    if (dirtyRoleNames.length === 0) return;
    setIsSavingBatch(true);
    try {
      const targets = dirtyRoleNames.map((roleName) => ({
        roleName,
        permissions: matrix[roleName] ?? [],
        description: roles.find((r) => r.name === roleName)?.description ?? '',
      }));

      const results = await Promise.allSettled(
        targets.map((item) =>
          iamApi.updateRole(item.roleName, {
            name: item.roleName,
            description: item.description,
            permissions: item.permissions,
          })
        )
      );

      const failedRoles: string[] = [];
      let firstErrorMessage = '';
      const nextPreserved: Record<string, string[]> = {};
      results.forEach((res, idx) => {
        if (res.status === 'rejected') {
          const item = targets[idx];
          if (item) {
            failedRoles.push(item.roleName);
            nextPreserved[item.roleName] = item.permissions;
          }
          if (!firstErrorMessage) {
            firstErrorMessage =
              res.reason instanceof ApiError
                ? getFriendlyErrorMessage(
                    res.reason.code,
                    res.reason.httpStatus,
                    locale
                  )
                : t.errors[9999];
          }
        }
      });

      preservedEditsRef.current = nextPreserved;
      await queryClient.invalidateQueries({ queryKey: iamKeys.roles });

      const succeededCount = results.length - failedRoles.length;

      if (failedRoles.length === 0) {
        pushToast({
          title: t.roles.savedToast(succeededCount),
          message: '',
          variant: 'success',
        });
      } else {
        pushToast({
          title: t.roles.partialErrorToast,
          message: `${succeededCount}/${results.length} · ${failedRoles.join(', ')}: ${firstErrorMessage}`,
          variant: 'warning',
        });
      }
    } finally {
      setIsSavingBatch(false);
    }
  };

  const handleCreateRole = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setCreateRoleError(null);
    const trimmed = newRoleName.trim().toUpperCase();
    if (!trimmed) {
      setCreateRoleError(t.errors[2007]);
      return;
    }

    saveRoleMutation.mutate(
      {
        isNew: true,
        body: {
          name: trimmed,
          description: newRoleDesc.trim(),
          permissions: [],
        },
      },
      {
        onSuccess: () => {
          setCreateRoleOpen(false);
          setNewRoleName('');
          setNewRoleDesc('');
          pushToast({
            title: t.roles.createdRoleToast(trimmed),
            message: '',
            variant: 'success',
          });
        },
        onError: (err) => {
          setCreateRoleError(
            err instanceof ApiError
              ? getFriendlyErrorMessage(err.code, err.httpStatus, locale)
              : t.errors[9999]
          );
        },
      }
    );
  };

  const handleCreatePermission = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setCreatePermError(null);
    const trimmed = newPermName.trim().toUpperCase();
    if (!trimmed) {
      setCreatePermError(t.errors[2008]);
      return;
    }

    createPermissionMutation.mutate(
      {
        name: trimmed,
        description: newPermDesc.trim(),
      },
      {
        onSuccess: () => {
          setCreatePermOpen(false);
          setNewPermName('');
          setNewPermDesc('');
          pushToast({
            title: t.roles.createdPermToast(trimmed),
            message: '',
            variant: 'success',
          });
        },
        onError: (err) => {
          setCreatePermError(
            err instanceof ApiError
              ? getFriendlyErrorMessage(err.code, err.httpStatus, locale)
              : t.errors[9999]
          );
        },
      }
    );
  };

  const handleConfirmDeleteRole = () => {
    if (!deletingRoleName) return;
    const target = deletingRoleName;
    setDeleteRoleError(null);
    deleteRoleMutation.mutate(target, {
      onSuccess: () => {
        setDeletingRoleName(null);
        setDeleteRoleError(null);
        pushToast({
          title: t.roles.deletedRoleToast(target),
          message: '',
          variant: 'info',
        });
      },
      onError: (err) => {
        const msg =
          err instanceof ApiError
            ? getFriendlyErrorMessage(err.code, err.httpStatus, locale)
            : t.errors[9999];
        setDeleteRoleError(msg);
        pushToast({
          title: t.alerts.actionFailedTitle,
          message: msg,
          variant: 'danger',
        });
      },
    });
  };

  const handleConfirmDeletePermission = () => {
    if (!deletingPermName) return;
    const target = deletingPermName;
    setDeletePermError(null);
    deletePermissionMutation.mutate(target, {
      onSuccess: () => {
        setDeletingPermName(null);
        setDeletePermError(null);
        pushToast({
          title: t.roles.deletedPermToast(target),
          message: '',
          variant: 'info',
        });
      },
      onError: (err) => {
        const msg =
          err instanceof ApiError
            ? getFriendlyErrorMessage(err.code, err.httpStatus, locale)
            : t.errors[9999];
        setDeletePermError(msg);
        pushToast({
          title: t.alerts.actionFailedTitle,
          message: msg,
          variant: 'danger',
        });
      },
    });
  };

  const isLoading = rolesQuery.isLoading || permissionsQuery.isLoading;
  const isError = rolesQuery.isError || permissionsQuery.isError;
  const hasDirty = dirtyRoleNames.length > 0;

  return (
    <div className="page">

      <PageHeader
        title={t.roles.title}
        actions={
          <>
            <Button
              variant="secondary"
              size="md"
              onClick={() => {
                setNewPermName('');
                setNewPermDesc('');
                setCreatePermError(null);
                setCreatePermOpen(true);
              }}
            >
              <Key size={16} strokeWidth={1.5} aria-hidden="true" />
              <span>{t.roles.addPermission}</span>
            </Button>
            <Button
              variant={hasDirty ? 'secondary' : 'primary'}
              size="md"
              onClick={() => {
                setNewRoleName('');
                setNewRoleDesc('');
                setCreateRoleError(null);
                setCreateRoleOpen(true);
              }}
            >
              <ShieldPlus size={16} strokeWidth={1.5} aria-hidden="true" />
              <span>{t.roles.addRole}</span>
            </Button>
          </>
        }
      />

      {isLoading ? (
        <div className="space-y-3 rounded-surface border border-border-base bg-surface p-4">
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : isError ? (
        <ErrorBanner
          message={t.errors[9999]}
          onRetry={() => {
            void rolesQuery.refetch();
            void permissionsQuery.refetch();
          }}
        />
      ) : roles.length === 0 || permissions.length === 0 ? (
        <EmptyState
          title={t.roles.emptyTitle}
          description={t.roles.emptyDesc}
          actionLabel={t.roles.addRole}
          onAction={() => {
            setNewRoleName('');
            setNewRoleDesc('');
            setCreateRoleError(null);
            setCreateRoleOpen(true);
          }}
        />
      ) : (
        <TableSurface>
          <TableScroll>
            <Table>
              <TableHead>
                <TableRow className="hover:bg-surface">
                  <TableHeaderCell className="sticky left-0 z-10 min-w-[260px] border-r border-border-base bg-surface">
                    {t.roles.matrixHeader}
                  </TableHeaderCell>
                  {roles.map((role) => {
                    const isDirty = dirtyRoleNames.includes(role.name);
                    return (
                      <TableHeaderCell
                        key={role.name}
                        align="center"
                        className="w-[176px] min-w-[176px] max-w-[176px] align-top py-3"
                      >
                        <div className="flex items-start justify-between gap-1">
                          <div className="min-w-0 flex-1 text-left">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate font-mono text-caption font-semibold text-ink">
                                {role.name}
                              </span>
                              {isDirty && (
                                <span
                                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-status-warn"
                                  aria-hidden="true"
                                />
                              )}
                            </div>
                            <p
                              title={role.description || t.roles.noDescription}
                              className="mt-0.5 truncate text-caption font-normal text-ink-muted"
                            >
                              {role.description || t.roles.noDescription}
                            </p>
                          </div>
                          {!SYSTEM_ROLES.has(role.name) && (
                            <RowActionMenu
                              testId={`role-menu-${role.name}`}
                              items={[
                                {
                                  key: 'delete',
                                  label: t.roles.deleteRoleAction,
                                  danger: true,
                                  onClick: () => {
                                    setDeleteRoleError(null);
                                    setDeletingRoleName(role.name);
                                  },
                                },
                              ]}
                            />
                          )}
                        </div>
                      </TableHeaderCell>
                    );
                  })}
                </TableRow>
              </TableHead>
              <TableBody>
                {permissions.map((perm) => (
                  <TableRow key={perm.name}>
                    <TableCell className="sticky left-0 z-10 min-w-[260px] border-r border-border-base bg-surface">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate font-mono text-body font-medium text-ink">
                            {perm.name}
                          </div>
                          <div
                            title={perm.description || t.roles.noDescription}
                            className="truncate text-caption text-ink-muted"
                          >
                            {perm.description || t.roles.noDescription}
                          </div>
                        </div>
                        <RowActionMenu
                          testId={`perm-menu-${perm.name}`}
                          items={[
                            {
                              key: 'delete',
                              label: t.roles.deletePermAction,
                              danger: true,
                              onClick: () => {
                                setDeletePermError(null);
                                setDeletingPermName(perm.name);
                              },
                            },
                          ]}
                        />
                      </div>
                    </TableCell>

                    {roles.map((role) => {
                      const checked = (matrix[role.name] ?? []).includes(
                        perm.name
                      );
                      const isAdminCorePerm =
                        role.name === 'ADMIN' &&
                        ADMIN_LOCKED_PERMISSIONS.has(perm.name);
                      return (
                        <TableCell
                          key={role.name}
                          align="center"
                          className="w-[176px] min-w-[176px] max-w-[176px]"
                        >
                          <input
                            type="checkbox"
                            aria-label={t.roles.toggleCellAria(
                              perm.name,
                              role.name
                            )}
                            checked={checked}
                            disabled={isAdminCorePerm}
                            onChange={() =>
                              handleToggleCell(role.name, perm.name)
                            }
                            className={`h-4 w-4 rounded-badge border-border-input accent-primary ${
                              isAdminCorePerm
                                ? 'cursor-not-allowed opacity-50'
                                : 'cursor-pointer'
                            }`}
                          />
                        </TableCell>
                      );
                    })}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableScroll>
        </TableSurface>
      )}

      {hasDirty && (
        <div
          data-testid="roles-save-bar"
          className="flex flex-wrap items-center justify-between gap-3 rounded-surface border border-border-base bg-surface px-4 py-3"
        >
          <StatusIndicator
            tone="warn"
            label={t.roles.unsavedChanges(dirtyRoleNames.length)}
          />
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="md"
              disabled={isSavingBatch}
              onClick={handleDiscardChanges}
            >
              {t.roles.discardChanges}
            </Button>
            <Button
              variant="primary"
              size="md"
              disabled={isSavingBatch}
              onClick={() => void handleSaveAllChanges()}
            >
              {isSavingBatch ? t.common.saving : t.roles.saveChanges}
            </Button>
          </div>
        </div>
      )}

      <ModalDialog
        open={createRoleOpen}
        title={t.roles.createRoleTitle}
        onClose={() => setCreateRoleOpen(false)}
      >
        <form onSubmit={handleCreateRole} className="space-y-4">
          {createRoleError && <ErrorBanner message={createRoleError} />}

          <FormField
            label={t.roles.roleCode}
            htmlFor="new-role-name"
            required
          >
            <Input
              id="new-role-name"
              type="text"
              value={newRoleName}
              onChange={(e) => setNewRoleName(e.target.value)}
              placeholder="AUDITOR"
              className="font-mono uppercase"
            />
          </FormField>

          <FormField label={t.roles.description} htmlFor="new-role-desc">
            <Input
              id="new-role-desc"
              type="text"
              value={newRoleDesc}
              onChange={(e) => setNewRoleDesc(e.target.value)}
            />
          </FormField>

          <div className="flex items-center justify-end gap-2 border-t border-border-base pt-4">
            <Button
              variant="secondary"
              size="md"
              onClick={() => setCreateRoleOpen(false)}
            >
              {t.common.cancel}
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="md"
              disabled={saveRoleMutation.isPending}
            >
              {saveRoleMutation.isPending
                ? t.common.saving
                : t.roles.createRoleSubmit}
            </Button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={createPermOpen}
        title={t.roles.createPermTitle}
        onClose={() => setCreatePermOpen(false)}
      >
        <form onSubmit={handleCreatePermission} className="space-y-4">
          {createPermError && <ErrorBanner message={createPermError} />}

          <FormField
            label={t.roles.permCode}
            htmlFor="new-perm-name"
            required
          >
            <Input
              id="new-perm-name"
              type="text"
              value={newPermName}
              onChange={(e) => setNewPermName(e.target.value)}
              placeholder="EXPORT_AUDIT_LOG"
              className="font-mono uppercase"
            />
          </FormField>

          <FormField label={t.roles.description} htmlFor="new-perm-desc">
            <Input
              id="new-perm-desc"
              type="text"
              value={newPermDesc}
              onChange={(e) => setNewPermDesc(e.target.value)}
            />
          </FormField>

          <div className="flex items-center justify-end gap-2 border-t border-border-base pt-4">
            <Button
              variant="secondary"
              size="md"
              onClick={() => setCreatePermOpen(false)}
            >
              {t.common.cancel}
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="md"
              disabled={createPermissionMutation.isPending}
            >
              {createPermissionMutation.isPending
                ? t.common.saving
                : t.roles.createPermSubmit}
            </Button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={Boolean(deletingRoleName)}
        title={t.roles.deleteRoleTitle(deletingRoleName ?? '')}
        description={t.roles.deleteRoleConfirm(deletingRoleName ?? '')}
        onClose={() => {
          setDeletingRoleName(null);
          setDeleteRoleError(null);
        }}
      >
        <div className="space-y-4">
          {deleteRoleError && <ErrorBanner message={deleteRoleError} />}
          <div className="flex items-center justify-end gap-2 border-t border-border-base pt-4">
            <Button
              variant="secondary"
              size="md"
              onClick={() => {
                setDeletingRoleName(null);
                setDeleteRoleError(null);
              }}
            >
              {t.common.cancel}
            </Button>
            <Button
              variant="dangerSolid"
              size="md"
              onClick={handleConfirmDeleteRole}
              disabled={deleteRoleMutation.isPending}
            >
              {deleteRoleMutation.isPending
                ? t.common.deleting
                : t.common.confirmDelete}
            </Button>
          </div>
        </div>
      </ModalDialog>

      <ModalDialog
        open={Boolean(deletingPermName)}
        title={t.roles.deletePermTitle(deletingPermName ?? '')}
        description={t.roles.deletePermConfirm(deletingPermName ?? '')}
        onClose={() => {
          setDeletingPermName(null);
          setDeletePermError(null);
        }}
      >
        <div className="space-y-4">
          {deletePermError && <ErrorBanner message={deletePermError} />}
          <div className="flex items-center justify-end gap-2 border-t border-border-base pt-4">
            <Button
              variant="secondary"
              size="md"
              onClick={() => {
                setDeletingPermName(null);
                setDeletePermError(null);
              }}
            >
              {t.common.cancel}
            </Button>
            <Button
              variant="dangerSolid"
              size="md"
              onClick={handleConfirmDeletePermission}
              disabled={deletePermissionMutation.isPending}
            >
              {deletePermissionMutation.isPending
                ? t.common.deleting
                : t.common.confirmDelete}
            </Button>
          </div>
        </div>
      </ModalDialog>
    </div>
  );
}
