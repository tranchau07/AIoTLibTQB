'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Key, ShieldPlus } from 'lucide-react';
import {
  Button,
  EmptyState,
  ErrorBanner,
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
import { ApiError } from '@/lib/http/error-mapper';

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
  const { t } = useI18n();
  const { pushToast } = useToast();

  const rolesQuery = useRolesQuery(capabilities.canManageRoles);
  const permissionsQuery = usePermissionsQuery(capabilities.canManageRoles);

  const saveRoleMutation = useSaveRoleMutation();
  const deleteRoleMutation = useDeleteRoleMutation();
  const createPermissionMutation = useCreatePermissionMutation();
  const deletePermissionMutation = useDeletePermissionMutation();

  const [matrix, setMatrix] = useState<Record<string, string[]>>({});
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
  const [deletingPermName, setDeletingPermName] = useState<string | null>(null);

  useEffect(() => {
    if (rolesQuery.data) {
      const next: Record<string, string[]> = {};
      for (const r of rolesQuery.data) {
        next[r.name] = (r.permissions ?? []).map((p) => p.name);
      }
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

  if (!capabilities.canManageRoles) {
    return (
      <div className="page">
        <ErrorBanner message={t.errors[1007]} />
      </div>
    );
  }

  const handleToggleCell = (roleName: string, permName: string) => {
    setMatrix((prev) => {
      const current = prev[roleName] ?? [];
      const updated = current.includes(permName)
        ? current.filter((p) => p !== permName)
        : [...current, permName];
      return { ...prev, [roleName]: updated };
    });
  };

  const handleDiscardChanges = () => {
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
      const results = await Promise.allSettled(
        dirtyRoleNames.map(async (roleName) => {
          const roleObj = roles.find((r) => r.name === roleName);
          return iamApi.updateRole(roleName, {
            name: roleName,
            description: roleObj?.description ?? '',
            permissions: matrix[roleName] ?? [],
          });
        })
      );

      await queryClient.invalidateQueries({ queryKey: iamKeys.roles });

      const succeededCount = results.filter(
        (res) => res.status === 'fulfilled'
      ).length;
      const failedCount = results.length - succeededCount;

      if (failedCount === 0) {
        pushToast({
          title: t.roles.savedToast(succeededCount),
          message: '',
          variant: 'success',
        });
      } else {
        pushToast({
          title: t.roles.partialErrorToast,
          message: `${succeededCount}/${results.length}`,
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
            err instanceof ApiError ? err.message : t.errors[9999]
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
            err instanceof ApiError ? err.message : t.errors[9999]
          );
        },
      }
    );
  };

  const handleConfirmDeleteRole = () => {
    if (!deletingRoleName) return;
    const target = deletingRoleName;
    deleteRoleMutation.mutate(target, {
      onSuccess: () => {
        setDeletingRoleName(null);
        pushToast({
          title: t.roles.deletedRoleToast(target),
          message: '',
          variant: 'info',
        });
      },
      onError: (err) => {
        setDeletingRoleName(null);
        pushToast({
          title: t.alerts.actionFailedTitle,
          message: err instanceof ApiError ? err.message : t.errors[9999],
          variant: 'danger',
        });
      },
    });
  };

  const handleConfirmDeletePermission = () => {
    if (!deletingPermName) return;
    const target = deletingPermName;
    deletePermissionMutation.mutate(target, {
      onSuccess: () => {
        setDeletingPermName(null);
        pushToast({
          title: t.roles.deletedPermToast(target),
          message: '',
          variant: 'info',
        });
      },
      onError: (err) => {
        setDeletingPermName(null);
        pushToast({
          title: t.alerts.actionFailedTitle,
          message: err instanceof ApiError ? err.message : t.errors[9999],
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
          onAction={() => setCreateRoleOpen(true)}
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
                          <RowActionMenu
                            testId={`role-menu-${role.name}`}
                            items={[
                              {
                                key: 'delete',
                                label: t.roles.deleteRoleAction,
                                danger: true,
                                onClick: () => setDeletingRoleName(role.name),
                              },
                            ]}
                          />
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
                              onClick: () => setDeletingPermName(perm.name),
                            },
                          ]}
                        />
                      </div>
                    </TableCell>

                    {roles.map((role) => {
                      const checked = (matrix[role.name] ?? []).includes(
                        perm.name
                      );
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
                            onChange={() =>
                              handleToggleCell(role.name, perm.name)
                            }
                            className="h-4 w-4 cursor-pointer rounded-badge border-border-input accent-primary"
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
        onClose={() => setDeletingRoleName(null)}
      >
        <div className="flex items-center justify-end gap-2 border-t border-border-base pt-4">
          <Button
            variant="secondary"
            size="md"
            onClick={() => setDeletingRoleName(null)}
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
      </ModalDialog>

      <ModalDialog
        open={Boolean(deletingPermName)}
        title={t.roles.deletePermTitle(deletingPermName ?? '')}
        description={t.roles.deletePermConfirm(deletingPermName ?? '')}
        onClose={() => setDeletingPermName(null)}
      >
        <div className="flex items-center justify-end gap-2 border-t border-border-base pt-4">
          <Button
            variant="secondary"
            size="md"
            onClick={() => setDeletingPermName(null)}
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
      </ModalDialog>
    </div>
  );
}
