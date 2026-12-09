import { httpClient } from '@/lib/http/client';
import type {
  AuthenticationRequest,
  AuthenticationResponse,
  LogoutRequest,
  RefreshRequest,
  UserResponse,
} from '@/types/api';

export const authApi = {
  login: (body: AuthenticationRequest) =>
    httpClient.post<AuthenticationResponse>('/auth/login', body, {
      skipAuth: true,
    }),

  refresh: (body: RefreshRequest) =>
    httpClient.post<AuthenticationResponse>('/auth/refresh', body, {
      skipAuth: true,
    }),

  logout: (body: LogoutRequest) =>
    httpClient.post<void>('/auth/logout', body, { skipAuth: true }),

  getMyInfo: () => httpClient.get<UserResponse>('/users/myInfo'),
};
