import React, { useState } from 'react';
import { View } from 'react-native';
import { Button, EmptyState, Gap, Label, Screen, StatusDot } from '../../ui/index.js';
import { Group, NavRow, formatDate } from '../you/shared.js';
import { useSafety } from '../../safety/useSafety.js';
import { safetyCopy } from '../../safety/copy.js';
import { emailReport } from './ReportScreen.js';

/**
 * Every report and block notification this phone has made, with where it
 * really is: waiting for internet, or received by AirLink (with the time the
 * moderation service confirmed it).
 */
export function MyReportsScreen(): React.JSX.Element {
  const safety = useSafety();
  const reports = safety.reports();
  const [sending, setSending] = useState(false);
  const pending = reports.filter((r) => r.status === 'pending').length;

  if (reports.length === 0) {
    return (
      <Screen safeTop={false}>
        <View style={{ flex: 1, justifyContent: 'center' }}>
          <EmptyState icon="inbox" title={safetyCopy.myReports.emptyTitle} body={safetyCopy.myReports.emptyBody} />
        </View>
      </Screen>
    );
  }

  return (
    <Screen scroll safeTop={false}>
      <Gap size="md" />
      <Group>
        {reports.map((report) => {
          const status = safetyCopy.report.status[report.status];
          const kind = report.kind === 'block' ? safetyCopy.report.blockNotice : safetyCopy.report.categories[report.category as keyof typeof safetyCopy.report.categories];
          return (
            <NavRow
              key={report.reference}
              title={`${report.reference} · ${report.subjectName}`}
              subtitle={kind}
              caption={
                report.status === 'received' && report.receivedAt
                  ? `${status} · ${formatDate(report.receivedAt)}`
                  : `${status} · ${formatDate(report.createdAt)}`
              }
              left={<StatusDot tone={report.status === 'received' ? 'connected' : report.status === 'pending' ? 'warning' : 'disconnected'} />}
              {...(report.status !== 'received' && report.body ? { onPress: () => emailReport(report), accessibilityHint: safetyCopy.report.emailReport } : {})}
            />
          );
        })}
      </Group>
      {pending > 0 ? (
        <>
          <Gap size="md" />
          <Label variant="footnote" tone="tertiary">
            {safetyCopy.myReports.pendingFooter}
          </Label>
          <Gap size="md" />
          <Button
            title={safetyCopy.myReports.sendNow}
            variant="secondary"
            loading={sending}
            disabled={!safety.backendConfigured}
            disabledReason={safetyCopy.report.notConfigured}
            onPress={() => {
              setSending(true);
              void safety.flush().finally(() => setSending(false));
            }}
          />
        </>
      ) : null}
    </Screen>
  );
}
