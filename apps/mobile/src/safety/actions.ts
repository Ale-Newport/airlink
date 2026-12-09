/**
 * The report-and-block menu, offered wherever another person appears: a
 * message, a conversation, a game, an invitation, the nearby list and the
 * friends list. On iOS it is the system action sheet, so it looks, sounds and
 * reads to VoiceOver like every other iOS menu.
 */
import { ActionSheetIOS, Alert, Platform } from 'react-native';
import type { ReportContentKind } from '@airlink/core';
import { strings } from '@airlink/config';
import { haptic } from '../ui/index.js';
import type { SafetyCenter } from './safetyCenter.js';
import { safetyCopy } from './copy.js';

export interface SafetySubject {
  readonly peerId: string;
  readonly name: string;
  /** The live handle, so a block can drop the session at once. */
  readonly peerKey?: string;
}

export interface ReportTarget extends SafetySubject {
  readonly content?: { kind: ReportContentKind; text?: string; sentAt?: number };
}

/** Ask, then block. `onBlocked` runs after the block has taken effect. */
export function confirmBlock(center: SafetyCenter, subject: SafetySubject, onBlocked?: () => void): void {
  Alert.alert(safetyCopy.block.confirmTitle(subject.name), safetyCopy.block.confirmBody, [
    { text: strings.common.cancel, style: 'cancel' },
    {
      text: safetyCopy.block.confirm,
      style: 'destructive',
      onPress: () => {
        center.block(subject.peerId, subject.name, subject.peerKey);
        haptic('warning');
        onBlocked?.();
      },
    },
  ]);
}

export function confirmUnblock(center: SafetyCenter, subject: SafetySubject, onDone?: () => void): void {
  Alert.alert(safetyCopy.block.unblockTitle(subject.name), safetyCopy.block.unblockBody, [
    { text: strings.common.cancel, style: 'cancel' },
    {
      text: safetyCopy.block.unblock,
      onPress: () => {
        center.unblock(subject.peerId);
        onDone?.();
      },
    },
  ]);
}

/**
 * Report or block. `openReport` navigates to the report form; it is passed in
 * so this module never needs to know about navigation.
 */
export function showSafetyMenu(
  center: SafetyCenter,
  target: ReportTarget,
  openReport: (target: ReportTarget) => void,
  onBlocked?: () => void,
): void {
  const reportTitle = target.content?.kind === 'message' ? safetyCopy.report.menuReportMessage : safetyCopy.report.menuReport(target.name);
  const blocked = center.isRefused(target.peerId);
  const blockTitle = blocked ? safetyCopy.report.menuUnblock(target.name) : safetyCopy.report.menuBlock(target.name);
  const onBlockRow = (): void => {
    if (blocked) confirmUnblock(center, target);
    else confirmBlock(center, target, onBlocked);
  };

  if (Platform.OS === 'ios') {
    ActionSheetIOS.showActionSheetWithOptions(
      {
        options: [reportTitle, blockTitle, strings.common.cancel],
        destructiveButtonIndex: blocked ? undefined : 1,
        cancelButtonIndex: 2,
      },
      (index) => {
        if (index === 0) openReport(target);
        if (index === 1) onBlockRow();
      },
    );
    return;
  }
  Alert.alert(target.name, undefined, [
    { text: reportTitle, onPress: () => openReport(target) },
    { text: blockTitle, style: 'destructive', onPress: onBlockRow },
    { text: strings.common.cancel, style: 'cancel' },
  ]);
}
