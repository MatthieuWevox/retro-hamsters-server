// Généré à partir de protocol.v2.json. Modifier la source du contrat, puis régénérer.
export type RetroHamstersV2 = GameEvent | FxEvent | SocialEvent | State

export type GameId = string
export type InstanceId = string
export type Password = string
export type Token = string
export type Nickname = string
export type Seat = number
export type HamsterNumber = number
export type Color = 'red' | 'blue' | 'green' | 'white' | 'black' | 'yellow' | 'orange'
export type MapSize = 'small' | 'medium' | 'large' | 'giant'
export type SpectatorMode = 'public' | 'private'
export type Phase = 'lobby' | 'playing' | 'resolving' | 'paused' | 'finished'
export type Emote = 'hello' | 'wow' | 'gg' | 'oops'
/**
 * @minItems 2
 * @maxItems 2
 */
export type Segment = [number, number]
export type Result =
  | {
      kind: 'winner'
      seat: Seat
      name: Nickname
    }
  | {
      kind: 'draw'
    }
export type Join =
  | {
      name: Nickname
      password: Password
    }
  | {
      name: Nickname
      password: Password
      confirmSeat: Seat
      instanceId: InstanceId
    }
export type Action =
  | {
      commandId: string
      turnId: number
      kind: 'move'
      direction: 'left' | 'right'
      steps: number
    }
  | {
      commandId: string
      turnId: number
      kind: 'pistol'
      direction: 'left' | 'right'
      angle: number
    }
  | {
      commandId: string
      turnId: number
      kind: 'rocket'
      direction: 'left' | 'right'
      angle: number
      power: number
    }
  | {
      commandId: string
      turnId: number
      kind: 'grenade'
      direction: 'left' | 'right'
      angle: number
      power: number
    }
  | {
      commandId: string
      turnId: number
      kind: 'jump'
      direction: 'left' | 'right'
    }
  | {
      commandId: string
      turnId: number
      kind: 'pass'
    }
export type Social =
  | {
      kind: 'emote'
      emote: Emote
    }
  | {
      kind: 'chat'
      message: string
    }
export type Admission =
  | {
      version: 2
      instanceId: InstanceId
      revision: number
      gameId: GameId
      token: Token
      role: 'player'
      seat: Seat
      name: Nickname
      password?: Password
    }
  | {
      version: 2
      instanceId: InstanceId
      revision: number
      gameId: GameId
      token: Token
      role: 'spectator'
      seat: null
      name: null
    }
export type Access =
  | {
      version: 2
      instanceId: InstanceId
      revision: number
      gameId: GameId
      role: 'player'
      seat: Seat
      name: Nickname
    }
  | {
      version: 2
      instanceId: InstanceId
      revision: number
      gameId: GameId
      role: 'spectator'
      seat: null
      name: null
    }

export interface Models {
  GameId: GameId
  InstanceId: InstanceId
  Password: Password
  Token: Token
  Nickname: Nickname
  Seat: Seat
  HamsterNumber: HamsterNumber
  Color: Color
  MapSize: MapSize
  SpectatorMode: SpectatorMode
  Phase: Phase
  Emote: Emote
  Point: Point
  Segment: Segment
  Terrain: Terrain
  Settings: Settings
  MapProfile: MapProfile
  Wave: Wave
  Physics: Physics
  Rules: Rules
  Hamster: Hamster
  Player: Player
  Turn: Turn
  Result: Result
  State: State
  Empty: Empty
  Resume: Resume
  Create: Create
  Join: Join
  Spectate: Spectate
  EditSettings: EditSettings
  EditPlayer: EditPlayer
  Action: Action
  Social: Social
  Adapter: Adapter
  Admission: Admission
  Access: Access
  Offer: Offer
  PrivateCode: PrivateCode
  Ack: Ack
  ActionAck: ActionAck
  Problem: Problem
  Damage: Damage
  Fall: Fall
  ActionReport: ActionReport
  GameEvent: GameEvent
  FxEvent: FxEvent
  SocialEvent: SocialEvent
}
export interface Point {
  x: number
  y: number
}
export interface Terrain {
  width: number
  height: number
  /**
   * @minItems 1
   * @maxItems 270
   */
  rows: [Segment[], ...Segment[][]]
}
export interface Settings {
  map: MapSize
  hamsters: number
  spectators: SpectatorMode
}
export interface MapProfile {
  size: MapSize
  width: number
  height: number
}
export interface Wave {
  waveRadius: number
  push: number
  lift: number
}
export interface Physics {
  version: 2
  fallHeights: 4
  waveMs: number
  rocket: Wave
  grenade: Wave
  fuseMs: number
  pistol: {
    recoil: number
  }
}
export interface Rules {
  /**
   * @minItems 7
   * @maxItems 7
   */
  palette: [Color, Color, Color, Color, Color, Color, Color]
  /**
   * @minItems 4
   * @maxItems 4
   */
  maps: [MapProfile, MapProfile, MapProfile, MapProfile]
  theme: string
  turnMs: number
  heartbeatMs: number
  absenceMs: number
  emptyMs: number
  suddenDeathMs: number
  suddenDeathDamage: number
  width: number
  height: number
  hp: number
  maxSteps: number
  climb: number
  jumpHeight: number
  jumpDistance: number
  fallDamage: number
  maxWind: number
  burrowChance: number
  defaultWeapon: 'rocket'
  pistol: {
    damage: number
    stock: 10
  }
  rocket: {
    damage: number
    stock: null
    minPower: number
    maxPower: number
    radius: number
    crater: number
  }
  grenade: {
    damage: number
    stock: null
    minPower: number
    maxPower: number
    radius: number
    bounces: number
  }
}
export interface Hamster {
  number: HamsterNumber
  x: number
  y: number
  hp: number
}
export interface Player {
  seat: Seat
  name: Nickname
  color: Color
  ready: boolean
  connected: boolean
  /**
   * @minItems 0
   * @maxItems 4
   */
  hamsters: Hamster[]
  inventory: {
    rocket: null
    grenade: null
    pistol: number
  }
}
export interface Turn {
  id: number
  seat: Seat
  hamster: HamsterNumber
  wind: number
  deadline: number | null
  remainingMs: number
}
export interface State {
  version: 2
  instanceId: InstanceId
  revision: number
  gameId: GameId
  serverTime: number
  phase: Phase
  settings: Settings
  rules: Rules
  host: Seat
  /**
   * @minItems 1
   * @maxItems 4
   */
  players: [Player, ...Player[]]
  spectators: number
  /**
   * @minItems 1
   * @maxItems 4
   */
  order: [Seat, ...Seat[]]
  terrain: Terrain | null
  turn: Turn | null
  elapsedMs: number
  pausedSeat: Seat | null
  resolutionUntil: number | null
  result: Result | null
}
export interface Empty {}
export interface Resume {
  resumeId?: Token
}
export interface Create {
  name: Nickname
}
export interface Spectate {
  password?: Password
}
export interface EditSettings {
  map?: MapSize
  hamsters?: number
  spectators?: SpectatorMode
  password?: Password
}
export interface EditPlayer {
  color?: Color
  ready?: boolean
}
export interface Adapter {
  version: 2
  adapterToken: Token
  username: string
  redisPassword: Token
}
export interface Offer {
  version: 2
  instanceId: InstanceId
  revision: number
  gameId: GameId
  seat: Seat
  name: Nickname
  confirm: true
}
export interface PrivateCode {
  password: Password
}
export interface Ack {
  version: 2
  instanceId: InstanceId
  revision: number
  serverTime: number
}
export interface ActionAck {
  version: 2
  instanceId: InstanceId
  revision: number
  serverTime: number
  commandId: string
  turnId: number
}
export interface Problem {
  version: 2
  error: {
    code:
      | 'INVALID_REQUEST'
      | 'TOO_LARGE'
      | 'RATE_LIMITED'
      | 'ADAPTER_REQUIRED'
      | 'SESSION_INVALID'
      | 'SESSION_AWAY'
      | 'FORBIDDEN'
      | 'BAD_PASSWORD'
      | 'GAME_NOT_FOUND'
      | 'GAME_FULL'
      | 'NAME_TAKEN'
      | 'COLOR_TAKEN'
      | 'NOT_READY'
      | 'WRONG_PHASE'
      | 'NO_VACANCY'
      | 'SEAT_TAKEN'
      | 'NOT_YOUR_TURN'
      | 'STALE_TURN'
      | 'COMMAND_CONFLICT'
      | 'BLOCKED'
      | 'NO_AMMO'
      | 'BUSY'
      | 'UNAVAILABLE'
      | 'INTERNAL'
    message: string
  }
}
export interface Damage {
  seat: Seat
  hamster: HamsterNumber
  amount: number
  cause: 'hit' | 'splash' | 'fall' | 'void' | 'suddenDeath'
}
export interface Fall {
  seat: Seat
  hamster: HamsterNumber
  from: Point
  to: Point | null
}
export interface ActionReport {
  seat: Seat
  hamster: HamsterNumber
  kind: 'move' | 'pass' | 'pistol' | 'rocket' | 'grenade' | 'jump'
  from: Point
  impact: Point | null
  /**
   * @minItems 0
   * @maxItems 270
   */
  changedRows: number[]
  /**
   * @minItems 0
   * @maxItems 16
   */
  falls: Fall[]
  /**
   * @minItems 0
   * @maxItems 48
   */
  damage: Damage[]
}
export interface GameEvent {
  version: 2
  instanceId: InstanceId
  revision: number
  type:
    | 'created'
    | 'joined'
    | 'settingsChanged'
    | 'playerChanged'
    | 'presenceChanged'
    | 'started'
    | 'actionResolved'
    | 'turnChanged'
    | 'paused'
    | 'resumed'
    | 'finished'
  data: {
    state: State
    action?: ActionReport
    /**
     * @minItems 0
     * @maxItems 32
     */
    attrition?: Damage[]
    /**
     * @minItems 0
     * @maxItems 16
     */
    falls?: Fall[]
  }
}
export interface FxEvent {
  version: 2
  instanceId: InstanceId
  revision: number
  type: 'trajectory'
  /**
   * @minItems 1
   * @maxItems 1024
   */
  points: [Point, ...Point[]]
  durationMs: number
}
export interface SocialEvent {
  version: 2
  instanceId: InstanceId
  revision: number
  type: 'social'
  seat: Seat
  content: Social
}
