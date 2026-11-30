import type { JsonObject } from '../../types';

import raw from './matrix-fixture.json';

/**
 * `matrix-fixture.json` 的类型。该文件由 `scripts/extract-matrix-fixture.mjs`
 * 从盘点文档 05 §8.5 抽出，不要手改。
 */
export interface FixtureUser {
  user_id: string;
  displayname: string;
  kind: 'human' | 'manager' | 'worker';
  dashboard_level?: number;
  access_token?: string;
  device_id?: string;
  runtime?: string;
}

export interface FixtureMedia {
  mxc: string;
  filename: string;
  content_type: string;
  base64?: string;
  text?: string;
}

export interface FixtureEvent {
  id: string;
  sender: string;
  ago_s: number;
  content: JsonObject;
  type?: string;
  redacts?: string;
}

export interface FixtureReadState {
  receipt?: string;
  fully_read?: string;
  unread?: [number, number];
}

export interface FixtureRoom {
  room_id: string;
  name: null | string;
  creator: string;
  members: string[];
  invites?: { ago_s: number; inviter: string; user_id: string }[];
  read: Record<string, FixtureReadState>;
  generated_events?: { count: number };
  events: FixtureEvent[];
}

export interface MatrixFixture {
  server_name: string;
  homeserver: string;
  users: FixtureUser[];
  media: FixtureMedia[];
  rooms: FixtureRoom[];
}

export function loadMatrixFixture(): MatrixFixture {
  // JSON 推断出的字面量联合类型过宽且无用，这里收敛到上面的结构类型。
  return raw as unknown as MatrixFixture;
}
