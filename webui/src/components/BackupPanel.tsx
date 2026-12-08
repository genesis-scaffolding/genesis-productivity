import { useState } from "react";
import { Download, RotateCcw, Upload } from "lucide-react";

import { ApiError, apiUrl } from "@/api/client";
import { useRestoreBackup, useValidateBackup } from "@/api/mutations";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";

/**
 * The backup panel: download, validate, restore.
 *
 * Three steps, in this order, and the order is the point:
 *
 * 1. **Download** the current state. It is a plain link: the browser
 *    follows it and the session cookie rides along.
 * 2. **Validate** the archive the user picked. The validation changes
 *    nothing; it says whether the archive is usable and what it
 *    holds. The restore button stays disabled until the archive
 *    validates.
 * 3. **Restore**, and only after the user has acknowledged that the
 *    restore overwrites the account's data.
 *
 * The acknowledgement is not a formality: the restore wipes the
 * account's tasks, projects, events, sessions, journal entries and
 * contacts. The API takes a safety snapshot first, so a bad restore
 * is recoverable, and the panel says where that snapshot went.
 */
export function BackupPanel() {
  const [file, setFile] = useState<File | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const validate = useValidateBackup();
  const restore = useRestoreBackup();

  const report = validate.data;
  const restored = restore.data;
  const error =
    (validate.error instanceof ApiError ? validate.error.message : null) ??
    (restore.error instanceof ApiError ? restore.error.message : null);

  function pickFile(next: File | null) {
    setFile(next);
    setAcknowledged(false);
    validate.reset();
    restore.reset();
  }

  async function runValidation() {
    if (!file) return;
    try {
      await validate.mutateAsync(file);
    } catch {
      // The error is rendered from the mutation's state.
    }
  }

  async function runRestore() {
    if (!file) return;
    try {
      await restore.mutateAsync(file);
    } catch {
      // The error is rendered from the mutation's state.
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-body font-semibold text-ink">Download backup</CardTitle>
          <CardDescription>
            A zip archive of every task, project, calendar event, time log entry, journal entry,
            contact, and your profile and life story. Save the file somewhere safe.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="outline" size="sm" asChild>
            <a href={apiUrl("/backup")} download="genesis-backup.zip">
              <Download aria-hidden="true" className="size-4" />
              Download backup archive
            </a>
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-body font-semibold text-ink">Restore from backup</CardTitle>
          <CardDescription>
            Restoring overwrites every task, project, calendar event, time log entry, journal entry,
            contact, and your profile and life story. A snapshot of the current state is saved
            automatically before the overwrite.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="backup-archive">Backup archive</Label>
            <input
              id="backup-archive"
              type="file"
              accept=".zip,application/zip"
              className="block w-full text-body text-ink-muted file:mr-3 file:rounded-[var(--radius)] file:border file:border-line file:bg-panel-muted file:px-3 file:py-1.5 file:text-body file:text-ink"
              onChange={(event) => pickFile(event.target.files?.[0] ?? null)}
            />
          </div>

          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={runValidation}
            disabled={!file || validate.isPending}
          >
            <Upload aria-hidden="true" className="size-4" />
            {validate.isPending ? "Validating..." : "Validate the archive"}
          </Button>

          {report ? (
            <div className="space-y-2 rounded-[var(--radius)] border border-line bg-panel-muted/40 px-3 py-2 text-body">
              {report.manifest ? (
                <dl className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2">
                  <div className="flex gap-2">
                    <dt className="text-ink-muted">Schema version</dt>
                    <dd className="font-medium text-ink">{report.manifest.schema_version}</dd>
                  </div>
                  <div className="flex gap-2">
                    <dt className="text-ink-muted">Generator</dt>
                    <dd className="font-medium text-ink">{report.manifest.generator}</dd>
                  </div>
                  <div className="flex gap-2">
                    <dt className="text-ink-muted">Account</dt>
                    <dd className="font-medium text-ink">{report.manifest.username}</dd>
                  </div>
                  <div className="flex gap-2">
                    <dt className="text-ink-muted">Created at</dt>
                    <dd className="font-medium text-ink">{report.manifest.created_at}</dd>
                  </div>
                </dl>
              ) : null}
              {report.issues.length > 0 ? (
                <ul className="space-y-1 text-danger">
                  {report.issues.map((issue) => (
                    <li key={issue}>{issue}</li>
                  ))}
                </ul>
              ) : report.ok ? (
                <p className="text-success">The archive passed the structural validation.</p>
              ) : null}
            </div>
          ) : null}

          {error ? (
            <p role="alert" className="text-body text-danger">
              {error}
            </p>
          ) : null}

          <div className="flex items-center gap-2">
            <Checkbox
              id="backup-acknowledge"
              checked={acknowledged}
              disabled={!report?.ok}
              onCheckedChange={(checked) => setAcknowledged(checked === true)}
            />
            <Label htmlFor="backup-acknowledge" className="font-normal text-ink-muted">
              I understand this will overwrite my current data.
            </Label>
          </div>

          <Button
            type="button"
            size="sm"
            variant="destructive"
            onClick={runRestore}
            disabled={!file || !report?.ok || !acknowledged || restore.isPending}
          >
            <RotateCcw aria-hidden="true" className="size-4" />
            {restore.isPending ? "Restoring..." : "Restore from this archive"}
          </Button>

          {restored ? (
            <div className="space-y-1 rounded-[var(--radius)] border border-line bg-panel-muted/40 px-3 py-2 text-body">
              <p className="text-success">The restore is complete.</p>
              <p className="text-ink-muted">
                Restored {restored.projects} projects, {restored.tasks} tasks, {restored.events} events,{" "}
                {restored.time_log} sessions, {restored.journal} journal entries, {restored.contacts}{" "}
                contacts.
              </p>
              {restored.safety_backup ? (
                <p className="text-ink-muted">
                  The pre-restore snapshot is at{" "}
                  <span className="font-mono text-label">{restored.safety_backup}</span>. Keep it until you
                  are sure the restore was what you wanted.
                </p>
              ) : null}
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
