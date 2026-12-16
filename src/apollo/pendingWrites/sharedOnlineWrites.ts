import {
  ExchangeDeviceCredentialDocument,
  IssueDeviceCredentialDocument,
  LoginDocument,
  RefreshTokenDocument,
  RegisterDocument,
  RevokeDeviceCredentialDocument,
} from '#operations/auth/auth.generated';
import {
  RegisterDeviceDocument,
  UpdateDeviceDocument,
} from '#operations/auth/device.generated';
import { RecordConsentDocument } from '#operations/user/user.generated';
import {
  ConfirmItemImageUploadDocument,
  ConfirmProfileImageUploadDocument,
  CreateImageUploadUrlDocument,
} from '#operations/image/imageUpload.generated';
import { defineOnlineWrite, type OnlineWrite } from './defineOnlineWrite';

// Sent by the core's services and the kit, not by one feature.
export const SHARED_ONLINE_WRITES: readonly OnlineWrite[] = [
  defineOnlineWrite(LoginDocument, { needs: 'identity' }),
  defineOnlineWrite(RegisterDocument, { needs: 'identity' }),
  defineOnlineWrite(ExchangeDeviceCredentialDocument, { needs: 'identity' }),
  defineOnlineWrite(IssueDeviceCredentialDocument, { needs: 'identity' }),
  defineOnlineWrite(RevokeDeviceCredentialDocument, { needs: 'identity' }),
  defineOnlineWrite(RegisterDeviceDocument, { needs: 'identity' }),
  defineOnlineWrite(UpdateDeviceDocument, { needs: 'identity' }),
  defineOnlineWrite(RefreshTokenDocument, { needs: 'session' }),
  defineOnlineWrite(CreateImageUploadUrlDocument, { needs: 'upload' }),
  defineOnlineWrite(ConfirmItemImageUploadDocument, { needs: 'upload' }),
  defineOnlineWrite(ConfirmProfileImageUploadDocument, { needs: 'upload' }),
  defineOnlineWrite(RecordConsentDocument, { needs: 'consent' }),
];
