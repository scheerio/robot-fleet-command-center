/* Generated from contracts/schemas by apps/web/scripts/gen-contracts.mjs. Do not edit. */
// @ts-nocheck
/* eslint-disable */
'use strict';
export const validateServerMessage = validate20;
const schema31 = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: 'https://rfcc.local/schemas/ws.schema.json',
  title: 'ServerMessage',
  description:
    'Fleet server -> console WebSocket messages. On connect the server sends one snapshot (robots, alarm board, limits), then robots messages about every 100 ms listing only the robots that changed, and an alarms message with the whole board whenever it changes, and a dispatch message (task queue, recent commands, chargers) whenever that changes.',
  $defs: {
    robot: {
      title: 'RobotView',
      type: 'object',
      additionalProperties: false,
      required: ['telemetry', 'online', 'received_at'],
      properties: {
        telemetry: { $ref: 'telemetry.schema.json', description: 'Latest telemetry' },
        online: {
          type: 'boolean',
          description: "False after the robot's Last Will (offline) arrives",
        },
        received_at: {
          type: 'integer',
          description: 'Unix ms when the server received the latest telemetry',
        },
      },
    },
    snapshot: {
      title: 'SnapshotMessage',
      type: 'object',
      additionalProperties: false,
      required: [
        'type',
        'site_id',
        'server_time',
        'robots',
        'demo',
        'public',
        'limits',
        'alarms',
        'incidents',
        'dispatch',
      ],
      properties: {
        type: { const: 'snapshot' },
        site_id: { type: 'string' },
        server_time: { type: 'integer' },
        robots: { type: 'array', items: { $ref: '#/$defs/robot' } },
        demo: { type: 'boolean', description: 'Demo controls (fault injection) are enabled' },
        public: {
          description:
            'Set on the shared public demo: operator actions are rate-limited per visitor and the fleet is reset on a schedule. Null otherwise.',
          oneOf: [
            { type: 'null' },
            {
              type: 'object',
              additionalProperties: false,
              required: ['reset_every_s'],
              properties: {
                reset_every_s: {
                  type: 'integer',
                  minimum: 60,
                  description:
                    'Paused and e-stopped robots and paused dispatch are reset this often',
                },
              },
            },
          ],
        },
        limits: {
          type: 'array',
          items: { $ref: '#/$defs/limit' },
          description: 'Alarm limits, so the console can show them next to live values',
        },
        alarms: { type: 'array', items: { $ref: '#/$defs/alarm' } },
        incidents: { type: 'array', items: { $ref: '#/$defs/incident' } },
        dispatch: { $ref: '#/$defs/dispatchState' },
      },
    },
    robots: {
      title: 'RobotsMessage',
      type: 'object',
      additionalProperties: false,
      required: ['type', 'server_time', 'robots'],
      properties: {
        type: { const: 'robots' },
        server_time: { type: 'integer' },
        robots: { type: 'array', items: { $ref: '#/$defs/robot' } },
      },
    },
    severity: { title: 'Severity', enum: ['yellow', 'red'] },
    alarm: {
      title: 'Alarm',
      type: 'object',
      additionalProperties: false,
      required: [
        'id',
        'robot_id',
        'rule',
        'severity',
        'peak',
        'value',
        'message',
        'zone',
        'raised_at',
        'cleared_at',
        'acked_at',
        'acked_by',
        'incident_id',
      ],
      properties: {
        id: { type: 'string' },
        robot_id: { type: 'string' },
        rule: {
          title: 'AlarmRule',
          enum: [
            'BATTERY_LOW',
            'BATTERY_TEMP',
            'MOTOR_TEMP',
            'WIFI_WEAK',
            'LOCALIZATION',
            'OFFLINE',
            'STUCK',
            'ESTOP',
            'FAULT',
            'TASK_LATE',
            'NO_CHARGER',
          ],
        },
        severity: { $ref: '#/$defs/severity' },
        peak: { $ref: '#/$defs/severity' },
        value: {
          type: ['number', 'null'],
          description: 'Latest value of the measured channel; null for state rules',
        },
        message: { type: 'string' },
        zone: {
          type: ['string', 'null'],
          description: 'Zone where the robot was when the alarm was raised',
        },
        raised_at: { type: 'integer' },
        cleared_at: {
          type: ['integer', 'null'],
          description:
            'Set when the condition goes away; the alarm stays on the board until acknowledged',
        },
        acked_at: { type: ['integer', 'null'] },
        acked_by: { type: ['string', 'null'] },
        incident_id: { type: ['string', 'null'] },
      },
      description:
        'One alarm on the board. `severity` is the current level (the last one seen, if cleared); `peak` is the worst level since it was raised (latched). An alarm leaves the board once it is both cleared and acknowledged.',
    },
    incident: {
      title: 'Incident',
      type: 'object',
      additionalProperties: false,
      required: [
        'id',
        'rule',
        'zone',
        'severity',
        'alarm_ids',
        'robot_ids',
        'suggested_cause',
        'opened_at',
        'updated_at',
      ],
      properties: {
        id: { type: 'string' },
        rule: { $ref: '#/$defs/alarm/properties/rule' },
        zone: { type: 'string' },
        severity: { $ref: '#/$defs/severity' },
        alarm_ids: { type: 'array', items: { type: 'string' } },
        robot_ids: { type: 'array', items: { type: 'string' } },
        suggested_cause: { type: 'string' },
        opened_at: { type: 'integer' },
        updated_at: { type: 'integer' },
      },
      description:
        'Alarms with the same rule in the same zone within 60 s, grouped as one problem. `severity` is the worst peak among its alarms.',
    },
    limit: {
      title: 'Limit',
      type: 'object',
      additionalProperties: false,
      required: [
        'rule',
        'channel',
        'label',
        'unit',
        'yellow_low',
        'red_low',
        'yellow_high',
        'red_high',
        'hysteresis',
      ],
      properties: {
        rule: { $ref: '#/$defs/alarm/properties/rule' },
        channel: { type: 'string', description: 'Telemetry field, e.g. battery.soc' },
        label: { type: 'string' },
        unit: { type: 'string' },
        yellow_low: { type: ['number', 'null'] },
        red_low: { type: ['number', 'null'] },
        yellow_high: { type: ['number', 'null'] },
        red_high: { type: ['number', 'null'] },
        hysteresis: { type: 'number' },
      },
    },
    alarms: {
      title: 'AlarmsMessage',
      type: 'object',
      additionalProperties: false,
      required: ['type', 'server_time', 'alarms', 'incidents'],
      properties: {
        type: { const: 'alarms' },
        server_time: { type: 'integer' },
        alarms: {
          type: 'array',
          items: { $ref: '#/$defs/alarm' },
          description: 'The whole alarm board (it is small)',
        },
        incidents: { type: 'array', items: { $ref: '#/$defs/incident' } },
      },
    },
    command: {
      type: 'object',
      additionalProperties: false,
      required: [
        'id',
        'robot_id',
        'kind',
        'status',
        'reason',
        'operator',
        'task_id',
        'issued_at',
        'updated_at',
      ],
      properties: {
        id: { type: 'string', pattern: '^C-[0-9]{4,}$' },
        robot_id: { type: 'string', pattern: '^(AMR|HUM)-[0-9]{2,3}$' },
        kind: {
          enum: [
            'ASSIGN_TASK',
            'PAUSE',
            'RESUME',
            'RETURN_TO_DOCK',
            'CANCEL_TASK',
            'ESTOP',
            'CLEAR_ESTOP',
          ],
        },
        status: {
          title: 'CommandStatus',
          enum: ['issued', 'delivered', 'accepted', 'rejected', 'timed_out'],
          description:
            'issued: sent; delivered: the broker has it; accepted / rejected: the robot answered; timed_out: no answer in 10 s',
        },
        reason: { type: ['string', 'null'] },
        operator: { type: 'string', description: 'Operator name, or dispatcher' },
        task_id: { type: ['string', 'null'] },
        issued_at: { type: 'integer' },
        updated_at: { type: 'integer' },
      },
      title: 'CommandRecord',
    },
    dispatchState: {
      type: 'object',
      additionalProperties: false,
      required: ['auto_dispatch', 'workload', 'tasks', 'commands', 'chargers', 'charge_queue'],
      properties: {
        auto_dispatch: { type: 'boolean' },
        workload: { type: 'number', description: 'Generated order rate multiplier (1 = normal)' },
        tasks: {
          type: 'array',
          items: { $ref: 'task.schema.json' },
          description: 'Queued and active tasks, plus those finished in the last 10 minutes',
        },
        commands: {
          type: 'array',
          items: { $ref: '#/$defs/command' },
          description: 'The most recent commands, newest first',
        },
        chargers: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['id', 'robot_id'],
            properties: { id: { type: 'string' }, robot_id: { type: ['string', 'null'] } },
          },
        },
        charge_queue: {
          type: 'array',
          items: { type: 'string' },
          description: 'Robots waiting for a free charger, lowest battery first',
        },
      },
      title: 'DispatchState',
    },
    dispatch: {
      type: 'object',
      additionalProperties: false,
      required: ['type', 'server_time', 'dispatch'],
      properties: {
        type: { const: 'dispatch' },
        server_time: { type: 'integer' },
        dispatch: { $ref: '#/$defs/dispatchState' },
      },
      title: 'DispatchMessage',
    },
  },
  oneOf: [
    { $ref: '#/$defs/snapshot' },
    { $ref: '#/$defs/robots' },
    { $ref: '#/$defs/alarms' },
    { $ref: '#/$defs/dispatch' },
  ],
};
const schema32 = {
  title: 'SnapshotMessage',
  type: 'object',
  additionalProperties: false,
  required: [
    'type',
    'site_id',
    'server_time',
    'robots',
    'demo',
    'public',
    'limits',
    'alarms',
    'incidents',
    'dispatch',
  ],
  properties: {
    type: { const: 'snapshot' },
    site_id: { type: 'string' },
    server_time: { type: 'integer' },
    robots: { type: 'array', items: { $ref: '#/$defs/robot' } },
    demo: { type: 'boolean', description: 'Demo controls (fault injection) are enabled' },
    public: {
      description:
        'Set on the shared public demo: operator actions are rate-limited per visitor and the fleet is reset on a schedule. Null otherwise.',
      oneOf: [
        { type: 'null' },
        {
          type: 'object',
          additionalProperties: false,
          required: ['reset_every_s'],
          properties: {
            reset_every_s: {
              type: 'integer',
              minimum: 60,
              description: 'Paused and e-stopped robots and paused dispatch are reset this often',
            },
          },
        },
      ],
    },
    limits: {
      type: 'array',
      items: { $ref: '#/$defs/limit' },
      description: 'Alarm limits, so the console can show them next to live values',
    },
    alarms: { type: 'array', items: { $ref: '#/$defs/alarm' } },
    incidents: { type: 'array', items: { $ref: '#/$defs/incident' } },
    dispatch: { $ref: '#/$defs/dispatchState' },
  },
};
const func1 = Object.prototype.hasOwnProperty;
const schema33 = {
  title: 'RobotView',
  type: 'object',
  additionalProperties: false,
  required: ['telemetry', 'online', 'received_at'],
  properties: {
    telemetry: { $ref: 'telemetry.schema.json', description: 'Latest telemetry' },
    online: { type: 'boolean', description: "False after the robot's Last Will (offline) arrives" },
    received_at: {
      type: 'integer',
      description: 'Unix ms when the server received the latest telemetry',
    },
  },
};
const schema34 = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: 'https://rfcc.local/schemas/telemetry.schema.json',
  title: 'Telemetry',
  description: 'Robot telemetry',
  type: 'object',
  additionalProperties: false,
  required: [
    'robot_id',
    'model',
    'seq',
    't',
    'pose',
    'speed',
    'state',
    'battery',
    'motor_temp_max',
    'wifi_rssi',
    'loc_confidence',
    'payload_kg',
    'task_id',
    'error_codes',
    'path',
  ],
  properties: {
    robot_id: { type: 'string', pattern: '^(AMR|HUM)-[0-9]{2,3}$' },
    model: { enum: ['AMR', 'HUM'] },
    seq: { type: 'integer', minimum: 0, description: 'Per-robot counter; gaps mean lost messages' },
    t: { type: 'integer', description: 'Unix ms when the robot sampled this' },
    pose: {
      type: 'object',
      additionalProperties: false,
      required: ['x', 'y', 'theta'],
      properties: {
        x: { type: 'number', description: "m from the floor's west edge" },
        y: { type: 'number', description: "m from the floor's south edge" },
        theta: { type: 'number', description: 'heading, rad, counter-clockwise from east' },
      },
    },
    speed: { type: 'number', minimum: 0, description: 'm/s' },
    state: { enum: ['IDLE', 'NAVIGATING', 'WORKING', 'CHARGING', 'PAUSED', 'FAULT', 'ESTOP'] },
    battery: {
      type: 'object',
      additionalProperties: false,
      required: ['soc', 'temp'],
      properties: {
        soc: { type: 'number', minimum: 0, maximum: 100, description: '%' },
        temp: { type: 'number', description: '°C' },
      },
    },
    motor_temp_max: { type: 'number', description: '°C, hottest drive motor or arm joint' },
    wifi_rssi: { type: 'number', description: 'dBm' },
    loc_confidence: { type: 'number', minimum: 0, maximum: 1 },
    payload_kg: { type: 'number', minimum: 0 },
    task_id: { type: ['string', 'null'] },
    error_codes: { type: 'array', items: { type: 'string', pattern: '^E_[A-Z_]+$' } },
    path: {
      type: 'array',
      maxItems: 64,
      description:
        'Remaining route as cell centres [x, y] in m, next waypoint first (empty when not moving)',
      items: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 },
    },
  },
};
const pattern4 = new RegExp('^(AMR|HUM)-[0-9]{2,3}$', 'u');
const pattern5 = new RegExp('^E_[A-Z_]+$', 'u');
function validate22(
  data,
  { instancePath = '', parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate22.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (errors === 0) {
    if (data && typeof data == 'object' && !Array.isArray(data)) {
      let missing0;
      if (
        (data.telemetry === undefined && (missing0 = 'telemetry')) ||
        (data.online === undefined && (missing0 = 'online')) ||
        (data.received_at === undefined && (missing0 = 'received_at'))
      ) {
        validate22.errors = [
          {
            instancePath,
            schemaPath: '#/required',
            keyword: 'required',
            params: { missingProperty: missing0 },
            message: "must have required property '" + missing0 + "'",
          },
        ];
        return false;
      } else {
        const _errs1 = errors;
        for (const key0 in data) {
          if (!(key0 === 'telemetry' || key0 === 'online' || key0 === 'received_at')) {
            validate22.errors = [
              {
                instancePath,
                schemaPath: '#/additionalProperties',
                keyword: 'additionalProperties',
                params: { additionalProperty: key0 },
                message: 'must NOT have additional properties',
              },
            ];
            return false;
            break;
          }
        }
        if (_errs1 === errors) {
          if (data.telemetry !== undefined) {
            let data0 = data.telemetry;
            const _errs2 = errors;
            const _errs3 = errors;
            if (errors === _errs3) {
              if (data0 && typeof data0 == 'object' && !Array.isArray(data0)) {
                let missing1;
                if (
                  (data0.robot_id === undefined && (missing1 = 'robot_id')) ||
                  (data0.model === undefined && (missing1 = 'model')) ||
                  (data0.seq === undefined && (missing1 = 'seq')) ||
                  (data0.t === undefined && (missing1 = 't')) ||
                  (data0.pose === undefined && (missing1 = 'pose')) ||
                  (data0.speed === undefined && (missing1 = 'speed')) ||
                  (data0.state === undefined && (missing1 = 'state')) ||
                  (data0.battery === undefined && (missing1 = 'battery')) ||
                  (data0.motor_temp_max === undefined && (missing1 = 'motor_temp_max')) ||
                  (data0.wifi_rssi === undefined && (missing1 = 'wifi_rssi')) ||
                  (data0.loc_confidence === undefined && (missing1 = 'loc_confidence')) ||
                  (data0.payload_kg === undefined && (missing1 = 'payload_kg')) ||
                  (data0.task_id === undefined && (missing1 = 'task_id')) ||
                  (data0.error_codes === undefined && (missing1 = 'error_codes')) ||
                  (data0.path === undefined && (missing1 = 'path'))
                ) {
                  validate22.errors = [
                    {
                      instancePath: instancePath + '/telemetry',
                      schemaPath: 'telemetry.schema.json/required',
                      keyword: 'required',
                      params: { missingProperty: missing1 },
                      message: "must have required property '" + missing1 + "'",
                    },
                  ];
                  return false;
                } else {
                  const _errs5 = errors;
                  for (const key1 in data0) {
                    if (!func1.call(schema34.properties, key1)) {
                      validate22.errors = [
                        {
                          instancePath: instancePath + '/telemetry',
                          schemaPath: 'telemetry.schema.json/additionalProperties',
                          keyword: 'additionalProperties',
                          params: { additionalProperty: key1 },
                          message: 'must NOT have additional properties',
                        },
                      ];
                      return false;
                      break;
                    }
                  }
                  if (_errs5 === errors) {
                    if (data0.robot_id !== undefined) {
                      let data1 = data0.robot_id;
                      const _errs6 = errors;
                      if (errors === _errs6) {
                        if (typeof data1 === 'string') {
                          if (!pattern4.test(data1)) {
                            validate22.errors = [
                              {
                                instancePath: instancePath + '/telemetry/robot_id',
                                schemaPath: 'telemetry.schema.json/properties/robot_id/pattern',
                                keyword: 'pattern',
                                params: { pattern: '^(AMR|HUM)-[0-9]{2,3}$' },
                                message: 'must match pattern "' + '^(AMR|HUM)-[0-9]{2,3}$' + '"',
                              },
                            ];
                            return false;
                          }
                        } else {
                          validate22.errors = [
                            {
                              instancePath: instancePath + '/telemetry/robot_id',
                              schemaPath: 'telemetry.schema.json/properties/robot_id/type',
                              keyword: 'type',
                              params: { type: 'string' },
                              message: 'must be string',
                            },
                          ];
                          return false;
                        }
                      }
                      var valid2 = _errs6 === errors;
                    } else {
                      var valid2 = true;
                    }
                    if (valid2) {
                      if (data0.model !== undefined) {
                        let data2 = data0.model;
                        const _errs8 = errors;
                        if (!(data2 === 'AMR' || data2 === 'HUM')) {
                          validate22.errors = [
                            {
                              instancePath: instancePath + '/telemetry/model',
                              schemaPath: 'telemetry.schema.json/properties/model/enum',
                              keyword: 'enum',
                              params: { allowedValues: schema34.properties.model.enum },
                              message: 'must be equal to one of the allowed values',
                            },
                          ];
                          return false;
                        }
                        var valid2 = _errs8 === errors;
                      } else {
                        var valid2 = true;
                      }
                      if (valid2) {
                        if (data0.seq !== undefined) {
                          let data3 = data0.seq;
                          const _errs9 = errors;
                          if (!(
                            typeof data3 == 'number' &&
                            !(data3 % 1) &&
                            !isNaN(data3) &&
                            isFinite(data3)
                          )) {
                            validate22.errors = [
                              {
                                instancePath: instancePath + '/telemetry/seq',
                                schemaPath: 'telemetry.schema.json/properties/seq/type',
                                keyword: 'type',
                                params: { type: 'integer' },
                                message: 'must be integer',
                              },
                            ];
                            return false;
                          }
                          if (errors === _errs9) {
                            if (typeof data3 == 'number' && isFinite(data3)) {
                              if (data3 < 0 || isNaN(data3)) {
                                validate22.errors = [
                                  {
                                    instancePath: instancePath + '/telemetry/seq',
                                    schemaPath: 'telemetry.schema.json/properties/seq/minimum',
                                    keyword: 'minimum',
                                    params: { comparison: '>=', limit: 0 },
                                    message: 'must be >= 0',
                                  },
                                ];
                                return false;
                              }
                            }
                          }
                          var valid2 = _errs9 === errors;
                        } else {
                          var valid2 = true;
                        }
                        if (valid2) {
                          if (data0.t !== undefined) {
                            let data4 = data0.t;
                            const _errs11 = errors;
                            if (!(
                              typeof data4 == 'number' &&
                              !(data4 % 1) &&
                              !isNaN(data4) &&
                              isFinite(data4)
                            )) {
                              validate22.errors = [
                                {
                                  instancePath: instancePath + '/telemetry/t',
                                  schemaPath: 'telemetry.schema.json/properties/t/type',
                                  keyword: 'type',
                                  params: { type: 'integer' },
                                  message: 'must be integer',
                                },
                              ];
                              return false;
                            }
                            var valid2 = _errs11 === errors;
                          } else {
                            var valid2 = true;
                          }
                          if (valid2) {
                            if (data0.pose !== undefined) {
                              let data5 = data0.pose;
                              const _errs13 = errors;
                              if (errors === _errs13) {
                                if (data5 && typeof data5 == 'object' && !Array.isArray(data5)) {
                                  let missing2;
                                  if (
                                    (data5.x === undefined && (missing2 = 'x')) ||
                                    (data5.y === undefined && (missing2 = 'y')) ||
                                    (data5.theta === undefined && (missing2 = 'theta'))
                                  ) {
                                    validate22.errors = [
                                      {
                                        instancePath: instancePath + '/telemetry/pose',
                                        schemaPath:
                                          'telemetry.schema.json/properties/pose/required',
                                        keyword: 'required',
                                        params: { missingProperty: missing2 },
                                        message: "must have required property '" + missing2 + "'",
                                      },
                                    ];
                                    return false;
                                  } else {
                                    const _errs15 = errors;
                                    for (const key2 in data5) {
                                      if (!(key2 === 'x' || key2 === 'y' || key2 === 'theta')) {
                                        validate22.errors = [
                                          {
                                            instancePath: instancePath + '/telemetry/pose',
                                            schemaPath:
                                              'telemetry.schema.json/properties/pose/additionalProperties',
                                            keyword: 'additionalProperties',
                                            params: { additionalProperty: key2 },
                                            message: 'must NOT have additional properties',
                                          },
                                        ];
                                        return false;
                                        break;
                                      }
                                    }
                                    if (_errs15 === errors) {
                                      if (data5.x !== undefined) {
                                        let data6 = data5.x;
                                        const _errs16 = errors;
                                        if (!(typeof data6 == 'number' && isFinite(data6))) {
                                          validate22.errors = [
                                            {
                                              instancePath: instancePath + '/telemetry/pose/x',
                                              schemaPath:
                                                'telemetry.schema.json/properties/pose/properties/x/type',
                                              keyword: 'type',
                                              params: { type: 'number' },
                                              message: 'must be number',
                                            },
                                          ];
                                          return false;
                                        }
                                        var valid3 = _errs16 === errors;
                                      } else {
                                        var valid3 = true;
                                      }
                                      if (valid3) {
                                        if (data5.y !== undefined) {
                                          let data7 = data5.y;
                                          const _errs18 = errors;
                                          if (!(typeof data7 == 'number' && isFinite(data7))) {
                                            validate22.errors = [
                                              {
                                                instancePath: instancePath + '/telemetry/pose/y',
                                                schemaPath:
                                                  'telemetry.schema.json/properties/pose/properties/y/type',
                                                keyword: 'type',
                                                params: { type: 'number' },
                                                message: 'must be number',
                                              },
                                            ];
                                            return false;
                                          }
                                          var valid3 = _errs18 === errors;
                                        } else {
                                          var valid3 = true;
                                        }
                                        if (valid3) {
                                          if (data5.theta !== undefined) {
                                            let data8 = data5.theta;
                                            const _errs20 = errors;
                                            if (!(typeof data8 == 'number' && isFinite(data8))) {
                                              validate22.errors = [
                                                {
                                                  instancePath:
                                                    instancePath + '/telemetry/pose/theta',
                                                  schemaPath:
                                                    'telemetry.schema.json/properties/pose/properties/theta/type',
                                                  keyword: 'type',
                                                  params: { type: 'number' },
                                                  message: 'must be number',
                                                },
                                              ];
                                              return false;
                                            }
                                            var valid3 = _errs20 === errors;
                                          } else {
                                            var valid3 = true;
                                          }
                                        }
                                      }
                                    }
                                  }
                                } else {
                                  validate22.errors = [
                                    {
                                      instancePath: instancePath + '/telemetry/pose',
                                      schemaPath: 'telemetry.schema.json/properties/pose/type',
                                      keyword: 'type',
                                      params: { type: 'object' },
                                      message: 'must be object',
                                    },
                                  ];
                                  return false;
                                }
                              }
                              var valid2 = _errs13 === errors;
                            } else {
                              var valid2 = true;
                            }
                            if (valid2) {
                              if (data0.speed !== undefined) {
                                let data9 = data0.speed;
                                const _errs22 = errors;
                                if (errors === _errs22) {
                                  if (typeof data9 == 'number' && isFinite(data9)) {
                                    if (data9 < 0 || isNaN(data9)) {
                                      validate22.errors = [
                                        {
                                          instancePath: instancePath + '/telemetry/speed',
                                          schemaPath:
                                            'telemetry.schema.json/properties/speed/minimum',
                                          keyword: 'minimum',
                                          params: { comparison: '>=', limit: 0 },
                                          message: 'must be >= 0',
                                        },
                                      ];
                                      return false;
                                    }
                                  } else {
                                    validate22.errors = [
                                      {
                                        instancePath: instancePath + '/telemetry/speed',
                                        schemaPath: 'telemetry.schema.json/properties/speed/type',
                                        keyword: 'type',
                                        params: { type: 'number' },
                                        message: 'must be number',
                                      },
                                    ];
                                    return false;
                                  }
                                }
                                var valid2 = _errs22 === errors;
                              } else {
                                var valid2 = true;
                              }
                              if (valid2) {
                                if (data0.state !== undefined) {
                                  let data10 = data0.state;
                                  const _errs24 = errors;
                                  if (!(
                                    data10 === 'IDLE' ||
                                    data10 === 'NAVIGATING' ||
                                    data10 === 'WORKING' ||
                                    data10 === 'CHARGING' ||
                                    data10 === 'PAUSED' ||
                                    data10 === 'FAULT' ||
                                    data10 === 'ESTOP'
                                  )) {
                                    validate22.errors = [
                                      {
                                        instancePath: instancePath + '/telemetry/state',
                                        schemaPath: 'telemetry.schema.json/properties/state/enum',
                                        keyword: 'enum',
                                        params: { allowedValues: schema34.properties.state.enum },
                                        message: 'must be equal to one of the allowed values',
                                      },
                                    ];
                                    return false;
                                  }
                                  var valid2 = _errs24 === errors;
                                } else {
                                  var valid2 = true;
                                }
                                if (valid2) {
                                  if (data0.battery !== undefined) {
                                    let data11 = data0.battery;
                                    const _errs25 = errors;
                                    if (errors === _errs25) {
                                      if (
                                        data11 &&
                                        typeof data11 == 'object' &&
                                        !Array.isArray(data11)
                                      ) {
                                        let missing3;
                                        if (
                                          (data11.soc === undefined && (missing3 = 'soc')) ||
                                          (data11.temp === undefined && (missing3 = 'temp'))
                                        ) {
                                          validate22.errors = [
                                            {
                                              instancePath: instancePath + '/telemetry/battery',
                                              schemaPath:
                                                'telemetry.schema.json/properties/battery/required',
                                              keyword: 'required',
                                              params: { missingProperty: missing3 },
                                              message:
                                                "must have required property '" + missing3 + "'",
                                            },
                                          ];
                                          return false;
                                        } else {
                                          const _errs27 = errors;
                                          for (const key3 in data11) {
                                            if (!(key3 === 'soc' || key3 === 'temp')) {
                                              validate22.errors = [
                                                {
                                                  instancePath: instancePath + '/telemetry/battery',
                                                  schemaPath:
                                                    'telemetry.schema.json/properties/battery/additionalProperties',
                                                  keyword: 'additionalProperties',
                                                  params: { additionalProperty: key3 },
                                                  message: 'must NOT have additional properties',
                                                },
                                              ];
                                              return false;
                                              break;
                                            }
                                          }
                                          if (_errs27 === errors) {
                                            if (data11.soc !== undefined) {
                                              let data12 = data11.soc;
                                              const _errs28 = errors;
                                              if (errors === _errs28) {
                                                if (typeof data12 == 'number' && isFinite(data12)) {
                                                  if (data12 > 100 || isNaN(data12)) {
                                                    validate22.errors = [
                                                      {
                                                        instancePath:
                                                          instancePath + '/telemetry/battery/soc',
                                                        schemaPath:
                                                          'telemetry.schema.json/properties/battery/properties/soc/maximum',
                                                        keyword: 'maximum',
                                                        params: { comparison: '<=', limit: 100 },
                                                        message: 'must be <= 100',
                                                      },
                                                    ];
                                                    return false;
                                                  } else {
                                                    if (data12 < 0 || isNaN(data12)) {
                                                      validate22.errors = [
                                                        {
                                                          instancePath:
                                                            instancePath + '/telemetry/battery/soc',
                                                          schemaPath:
                                                            'telemetry.schema.json/properties/battery/properties/soc/minimum',
                                                          keyword: 'minimum',
                                                          params: { comparison: '>=', limit: 0 },
                                                          message: 'must be >= 0',
                                                        },
                                                      ];
                                                      return false;
                                                    }
                                                  }
                                                } else {
                                                  validate22.errors = [
                                                    {
                                                      instancePath:
                                                        instancePath + '/telemetry/battery/soc',
                                                      schemaPath:
                                                        'telemetry.schema.json/properties/battery/properties/soc/type',
                                                      keyword: 'type',
                                                      params: { type: 'number' },
                                                      message: 'must be number',
                                                    },
                                                  ];
                                                  return false;
                                                }
                                              }
                                              var valid4 = _errs28 === errors;
                                            } else {
                                              var valid4 = true;
                                            }
                                            if (valid4) {
                                              if (data11.temp !== undefined) {
                                                let data13 = data11.temp;
                                                const _errs30 = errors;
                                                if (!(
                                                  typeof data13 == 'number' && isFinite(data13)
                                                )) {
                                                  validate22.errors = [
                                                    {
                                                      instancePath:
                                                        instancePath + '/telemetry/battery/temp',
                                                      schemaPath:
                                                        'telemetry.schema.json/properties/battery/properties/temp/type',
                                                      keyword: 'type',
                                                      params: { type: 'number' },
                                                      message: 'must be number',
                                                    },
                                                  ];
                                                  return false;
                                                }
                                                var valid4 = _errs30 === errors;
                                              } else {
                                                var valid4 = true;
                                              }
                                            }
                                          }
                                        }
                                      } else {
                                        validate22.errors = [
                                          {
                                            instancePath: instancePath + '/telemetry/battery',
                                            schemaPath:
                                              'telemetry.schema.json/properties/battery/type',
                                            keyword: 'type',
                                            params: { type: 'object' },
                                            message: 'must be object',
                                          },
                                        ];
                                        return false;
                                      }
                                    }
                                    var valid2 = _errs25 === errors;
                                  } else {
                                    var valid2 = true;
                                  }
                                  if (valid2) {
                                    if (data0.motor_temp_max !== undefined) {
                                      let data14 = data0.motor_temp_max;
                                      const _errs32 = errors;
                                      if (!(typeof data14 == 'number' && isFinite(data14))) {
                                        validate22.errors = [
                                          {
                                            instancePath:
                                              instancePath + '/telemetry/motor_temp_max',
                                            schemaPath:
                                              'telemetry.schema.json/properties/motor_temp_max/type',
                                            keyword: 'type',
                                            params: { type: 'number' },
                                            message: 'must be number',
                                          },
                                        ];
                                        return false;
                                      }
                                      var valid2 = _errs32 === errors;
                                    } else {
                                      var valid2 = true;
                                    }
                                    if (valid2) {
                                      if (data0.wifi_rssi !== undefined) {
                                        let data15 = data0.wifi_rssi;
                                        const _errs34 = errors;
                                        if (!(typeof data15 == 'number' && isFinite(data15))) {
                                          validate22.errors = [
                                            {
                                              instancePath: instancePath + '/telemetry/wifi_rssi',
                                              schemaPath:
                                                'telemetry.schema.json/properties/wifi_rssi/type',
                                              keyword: 'type',
                                              params: { type: 'number' },
                                              message: 'must be number',
                                            },
                                          ];
                                          return false;
                                        }
                                        var valid2 = _errs34 === errors;
                                      } else {
                                        var valid2 = true;
                                      }
                                      if (valid2) {
                                        if (data0.loc_confidence !== undefined) {
                                          let data16 = data0.loc_confidence;
                                          const _errs36 = errors;
                                          if (errors === _errs36) {
                                            if (typeof data16 == 'number' && isFinite(data16)) {
                                              if (data16 > 1 || isNaN(data16)) {
                                                validate22.errors = [
                                                  {
                                                    instancePath:
                                                      instancePath + '/telemetry/loc_confidence',
                                                    schemaPath:
                                                      'telemetry.schema.json/properties/loc_confidence/maximum',
                                                    keyword: 'maximum',
                                                    params: { comparison: '<=', limit: 1 },
                                                    message: 'must be <= 1',
                                                  },
                                                ];
                                                return false;
                                              } else {
                                                if (data16 < 0 || isNaN(data16)) {
                                                  validate22.errors = [
                                                    {
                                                      instancePath:
                                                        instancePath + '/telemetry/loc_confidence',
                                                      schemaPath:
                                                        'telemetry.schema.json/properties/loc_confidence/minimum',
                                                      keyword: 'minimum',
                                                      params: { comparison: '>=', limit: 0 },
                                                      message: 'must be >= 0',
                                                    },
                                                  ];
                                                  return false;
                                                }
                                              }
                                            } else {
                                              validate22.errors = [
                                                {
                                                  instancePath:
                                                    instancePath + '/telemetry/loc_confidence',
                                                  schemaPath:
                                                    'telemetry.schema.json/properties/loc_confidence/type',
                                                  keyword: 'type',
                                                  params: { type: 'number' },
                                                  message: 'must be number',
                                                },
                                              ];
                                              return false;
                                            }
                                          }
                                          var valid2 = _errs36 === errors;
                                        } else {
                                          var valid2 = true;
                                        }
                                        if (valid2) {
                                          if (data0.payload_kg !== undefined) {
                                            let data17 = data0.payload_kg;
                                            const _errs38 = errors;
                                            if (errors === _errs38) {
                                              if (typeof data17 == 'number' && isFinite(data17)) {
                                                if (data17 < 0 || isNaN(data17)) {
                                                  validate22.errors = [
                                                    {
                                                      instancePath:
                                                        instancePath + '/telemetry/payload_kg',
                                                      schemaPath:
                                                        'telemetry.schema.json/properties/payload_kg/minimum',
                                                      keyword: 'minimum',
                                                      params: { comparison: '>=', limit: 0 },
                                                      message: 'must be >= 0',
                                                    },
                                                  ];
                                                  return false;
                                                }
                                              } else {
                                                validate22.errors = [
                                                  {
                                                    instancePath:
                                                      instancePath + '/telemetry/payload_kg',
                                                    schemaPath:
                                                      'telemetry.schema.json/properties/payload_kg/type',
                                                    keyword: 'type',
                                                    params: { type: 'number' },
                                                    message: 'must be number',
                                                  },
                                                ];
                                                return false;
                                              }
                                            }
                                            var valid2 = _errs38 === errors;
                                          } else {
                                            var valid2 = true;
                                          }
                                          if (valid2) {
                                            if (data0.task_id !== undefined) {
                                              let data18 = data0.task_id;
                                              const _errs40 = errors;
                                              if (typeof data18 !== 'string' && data18 !== null) {
                                                validate22.errors = [
                                                  {
                                                    instancePath:
                                                      instancePath + '/telemetry/task_id',
                                                    schemaPath:
                                                      'telemetry.schema.json/properties/task_id/type',
                                                    keyword: 'type',
                                                    params: {
                                                      type: schema34.properties.task_id.type,
                                                    },
                                                    message: 'must be string,null',
                                                  },
                                                ];
                                                return false;
                                              }
                                              var valid2 = _errs40 === errors;
                                            } else {
                                              var valid2 = true;
                                            }
                                            if (valid2) {
                                              if (data0.error_codes !== undefined) {
                                                let data19 = data0.error_codes;
                                                const _errs42 = errors;
                                                if (errors === _errs42) {
                                                  if (Array.isArray(data19)) {
                                                    var valid5 = true;
                                                    const len0 = data19.length;
                                                    for (let i0 = 0; i0 < len0; i0++) {
                                                      let data20 = data19[i0];
                                                      const _errs44 = errors;
                                                      if (errors === _errs44) {
                                                        if (typeof data20 === 'string') {
                                                          if (!pattern5.test(data20)) {
                                                            validate22.errors = [
                                                              {
                                                                instancePath:
                                                                  instancePath +
                                                                  '/telemetry/error_codes/' +
                                                                  i0,
                                                                schemaPath:
                                                                  'telemetry.schema.json/properties/error_codes/items/pattern',
                                                                keyword: 'pattern',
                                                                params: { pattern: '^E_[A-Z_]+$' },
                                                                message:
                                                                  'must match pattern "' +
                                                                  '^E_[A-Z_]+$' +
                                                                  '"',
                                                              },
                                                            ];
                                                            return false;
                                                          }
                                                        } else {
                                                          validate22.errors = [
                                                            {
                                                              instancePath:
                                                                instancePath +
                                                                '/telemetry/error_codes/' +
                                                                i0,
                                                              schemaPath:
                                                                'telemetry.schema.json/properties/error_codes/items/type',
                                                              keyword: 'type',
                                                              params: { type: 'string' },
                                                              message: 'must be string',
                                                            },
                                                          ];
                                                          return false;
                                                        }
                                                      }
                                                      var valid5 = _errs44 === errors;
                                                      if (!valid5) {
                                                        break;
                                                      }
                                                    }
                                                  } else {
                                                    validate22.errors = [
                                                      {
                                                        instancePath:
                                                          instancePath + '/telemetry/error_codes',
                                                        schemaPath:
                                                          'telemetry.schema.json/properties/error_codes/type',
                                                        keyword: 'type',
                                                        params: { type: 'array' },
                                                        message: 'must be array',
                                                      },
                                                    ];
                                                    return false;
                                                  }
                                                }
                                                var valid2 = _errs42 === errors;
                                              } else {
                                                var valid2 = true;
                                              }
                                              if (valid2) {
                                                if (data0.path !== undefined) {
                                                  let data21 = data0.path;
                                                  const _errs46 = errors;
                                                  if (errors === _errs46) {
                                                    if (Array.isArray(data21)) {
                                                      if (data21.length > 64) {
                                                        validate22.errors = [
                                                          {
                                                            instancePath:
                                                              instancePath + '/telemetry/path',
                                                            schemaPath:
                                                              'telemetry.schema.json/properties/path/maxItems',
                                                            keyword: 'maxItems',
                                                            params: { limit: 64 },
                                                            message:
                                                              'must NOT have more than 64 items',
                                                          },
                                                        ];
                                                        return false;
                                                      } else {
                                                        var valid6 = true;
                                                        const len1 = data21.length;
                                                        for (let i1 = 0; i1 < len1; i1++) {
                                                          let data22 = data21[i1];
                                                          const _errs48 = errors;
                                                          if (errors === _errs48) {
                                                            if (Array.isArray(data22)) {
                                                              if (data22.length > 2) {
                                                                validate22.errors = [
                                                                  {
                                                                    instancePath:
                                                                      instancePath +
                                                                      '/telemetry/path/' +
                                                                      i1,
                                                                    schemaPath:
                                                                      'telemetry.schema.json/properties/path/items/maxItems',
                                                                    keyword: 'maxItems',
                                                                    params: { limit: 2 },
                                                                    message:
                                                                      'must NOT have more than 2 items',
                                                                  },
                                                                ];
                                                                return false;
                                                              } else {
                                                                if (data22.length < 2) {
                                                                  validate22.errors = [
                                                                    {
                                                                      instancePath:
                                                                        instancePath +
                                                                        '/telemetry/path/' +
                                                                        i1,
                                                                      schemaPath:
                                                                        'telemetry.schema.json/properties/path/items/minItems',
                                                                      keyword: 'minItems',
                                                                      params: { limit: 2 },
                                                                      message:
                                                                        'must NOT have fewer than 2 items',
                                                                    },
                                                                  ];
                                                                  return false;
                                                                } else {
                                                                  var valid7 = true;
                                                                  const len2 = data22.length;
                                                                  for (
                                                                    let i2 = 0;
                                                                    i2 < len2;
                                                                    i2++
                                                                  ) {
                                                                    let data23 = data22[i2];
                                                                    const _errs50 = errors;
                                                                    if (!(
                                                                      typeof data23 == 'number' &&
                                                                      isFinite(data23)
                                                                    )) {
                                                                      validate22.errors = [
                                                                        {
                                                                          instancePath:
                                                                            instancePath +
                                                                            '/telemetry/path/' +
                                                                            i1 +
                                                                            '/' +
                                                                            i2,
                                                                          schemaPath:
                                                                            'telemetry.schema.json/properties/path/items/items/type',
                                                                          keyword: 'type',
                                                                          params: {
                                                                            type: 'number',
                                                                          },
                                                                          message: 'must be number',
                                                                        },
                                                                      ];
                                                                      return false;
                                                                    }
                                                                    var valid7 = _errs50 === errors;
                                                                    if (!valid7) {
                                                                      break;
                                                                    }
                                                                  }
                                                                }
                                                              }
                                                            } else {
                                                              validate22.errors = [
                                                                {
                                                                  instancePath:
                                                                    instancePath +
                                                                    '/telemetry/path/' +
                                                                    i1,
                                                                  schemaPath:
                                                                    'telemetry.schema.json/properties/path/items/type',
                                                                  keyword: 'type',
                                                                  params: { type: 'array' },
                                                                  message: 'must be array',
                                                                },
                                                              ];
                                                              return false;
                                                            }
                                                          }
                                                          var valid6 = _errs48 === errors;
                                                          if (!valid6) {
                                                            break;
                                                          }
                                                        }
                                                      }
                                                    } else {
                                                      validate22.errors = [
                                                        {
                                                          instancePath:
                                                            instancePath + '/telemetry/path',
                                                          schemaPath:
                                                            'telemetry.schema.json/properties/path/type',
                                                          keyword: 'type',
                                                          params: { type: 'array' },
                                                          message: 'must be array',
                                                        },
                                                      ];
                                                      return false;
                                                    }
                                                  }
                                                  var valid2 = _errs46 === errors;
                                                } else {
                                                  var valid2 = true;
                                                }
                                              }
                                            }
                                          }
                                        }
                                      }
                                    }
                                  }
                                }
                              }
                            }
                          }
                        }
                      }
                    }
                  }
                }
              } else {
                validate22.errors = [
                  {
                    instancePath: instancePath + '/telemetry',
                    schemaPath: 'telemetry.schema.json/type',
                    keyword: 'type',
                    params: { type: 'object' },
                    message: 'must be object',
                  },
                ];
                return false;
              }
            }
            var valid0 = _errs2 === errors;
          } else {
            var valid0 = true;
          }
          if (valid0) {
            if (data.online !== undefined) {
              const _errs52 = errors;
              if (typeof data.online !== 'boolean') {
                validate22.errors = [
                  {
                    instancePath: instancePath + '/online',
                    schemaPath: '#/properties/online/type',
                    keyword: 'type',
                    params: { type: 'boolean' },
                    message: 'must be boolean',
                  },
                ];
                return false;
              }
              var valid0 = _errs52 === errors;
            } else {
              var valid0 = true;
            }
            if (valid0) {
              if (data.received_at !== undefined) {
                let data25 = data.received_at;
                const _errs54 = errors;
                if (!(
                  typeof data25 == 'number' &&
                  !(data25 % 1) &&
                  !isNaN(data25) &&
                  isFinite(data25)
                )) {
                  validate22.errors = [
                    {
                      instancePath: instancePath + '/received_at',
                      schemaPath: '#/properties/received_at/type',
                      keyword: 'type',
                      params: { type: 'integer' },
                      message: 'must be integer',
                    },
                  ];
                  return false;
                }
                var valid0 = _errs54 === errors;
              } else {
                var valid0 = true;
              }
            }
          }
        }
      }
    } else {
      validate22.errors = [
        {
          instancePath,
          schemaPath: '#/type',
          keyword: 'type',
          params: { type: 'object' },
          message: 'must be object',
        },
      ];
      return false;
    }
  }
  validate22.errors = vErrors;
  return errors === 0;
}
validate22.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
const schema35 = {
  title: 'Limit',
  type: 'object',
  additionalProperties: false,
  required: [
    'rule',
    'channel',
    'label',
    'unit',
    'yellow_low',
    'red_low',
    'yellow_high',
    'red_high',
    'hysteresis',
  ],
  properties: {
    rule: { $ref: '#/$defs/alarm/properties/rule' },
    channel: { type: 'string', description: 'Telemetry field, e.g. battery.soc' },
    label: { type: 'string' },
    unit: { type: 'string' },
    yellow_low: { type: ['number', 'null'] },
    red_low: { type: ['number', 'null'] },
    yellow_high: { type: ['number', 'null'] },
    red_high: { type: ['number', 'null'] },
    hysteresis: { type: 'number' },
  },
};
const schema36 = {
  title: 'AlarmRule',
  enum: [
    'BATTERY_LOW',
    'BATTERY_TEMP',
    'MOTOR_TEMP',
    'WIFI_WEAK',
    'LOCALIZATION',
    'OFFLINE',
    'STUCK',
    'ESTOP',
    'FAULT',
    'TASK_LATE',
    'NO_CHARGER',
  ],
};
function validate24(
  data,
  { instancePath = '', parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate24.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (errors === 0) {
    if (data && typeof data == 'object' && !Array.isArray(data)) {
      let missing0;
      if (
        (data.rule === undefined && (missing0 = 'rule')) ||
        (data.channel === undefined && (missing0 = 'channel')) ||
        (data.label === undefined && (missing0 = 'label')) ||
        (data.unit === undefined && (missing0 = 'unit')) ||
        (data.yellow_low === undefined && (missing0 = 'yellow_low')) ||
        (data.red_low === undefined && (missing0 = 'red_low')) ||
        (data.yellow_high === undefined && (missing0 = 'yellow_high')) ||
        (data.red_high === undefined && (missing0 = 'red_high')) ||
        (data.hysteresis === undefined && (missing0 = 'hysteresis'))
      ) {
        validate24.errors = [
          {
            instancePath,
            schemaPath: '#/required',
            keyword: 'required',
            params: { missingProperty: missing0 },
            message: "must have required property '" + missing0 + "'",
          },
        ];
        return false;
      } else {
        const _errs1 = errors;
        for (const key0 in data) {
          if (!func1.call(schema35.properties, key0)) {
            validate24.errors = [
              {
                instancePath,
                schemaPath: '#/additionalProperties',
                keyword: 'additionalProperties',
                params: { additionalProperty: key0 },
                message: 'must NOT have additional properties',
              },
            ];
            return false;
            break;
          }
        }
        if (_errs1 === errors) {
          if (data.rule !== undefined) {
            let data0 = data.rule;
            const _errs2 = errors;
            if (!(
              data0 === 'BATTERY_LOW' ||
              data0 === 'BATTERY_TEMP' ||
              data0 === 'MOTOR_TEMP' ||
              data0 === 'WIFI_WEAK' ||
              data0 === 'LOCALIZATION' ||
              data0 === 'OFFLINE' ||
              data0 === 'STUCK' ||
              data0 === 'ESTOP' ||
              data0 === 'FAULT' ||
              data0 === 'TASK_LATE' ||
              data0 === 'NO_CHARGER'
            )) {
              validate24.errors = [
                {
                  instancePath: instancePath + '/rule',
                  schemaPath: '#/$defs/alarm/properties/rule/enum',
                  keyword: 'enum',
                  params: { allowedValues: schema36.enum },
                  message: 'must be equal to one of the allowed values',
                },
              ];
              return false;
            }
            var valid0 = _errs2 === errors;
          } else {
            var valid0 = true;
          }
          if (valid0) {
            if (data.channel !== undefined) {
              const _errs4 = errors;
              if (typeof data.channel !== 'string') {
                validate24.errors = [
                  {
                    instancePath: instancePath + '/channel',
                    schemaPath: '#/properties/channel/type',
                    keyword: 'type',
                    params: { type: 'string' },
                    message: 'must be string',
                  },
                ];
                return false;
              }
              var valid0 = _errs4 === errors;
            } else {
              var valid0 = true;
            }
            if (valid0) {
              if (data.label !== undefined) {
                const _errs6 = errors;
                if (typeof data.label !== 'string') {
                  validate24.errors = [
                    {
                      instancePath: instancePath + '/label',
                      schemaPath: '#/properties/label/type',
                      keyword: 'type',
                      params: { type: 'string' },
                      message: 'must be string',
                    },
                  ];
                  return false;
                }
                var valid0 = _errs6 === errors;
              } else {
                var valid0 = true;
              }
              if (valid0) {
                if (data.unit !== undefined) {
                  const _errs8 = errors;
                  if (typeof data.unit !== 'string') {
                    validate24.errors = [
                      {
                        instancePath: instancePath + '/unit',
                        schemaPath: '#/properties/unit/type',
                        keyword: 'type',
                        params: { type: 'string' },
                        message: 'must be string',
                      },
                    ];
                    return false;
                  }
                  var valid0 = _errs8 === errors;
                } else {
                  var valid0 = true;
                }
                if (valid0) {
                  if (data.yellow_low !== undefined) {
                    let data4 = data.yellow_low;
                    const _errs10 = errors;
                    if (!(typeof data4 == 'number' && isFinite(data4)) && data4 !== null) {
                      validate24.errors = [
                        {
                          instancePath: instancePath + '/yellow_low',
                          schemaPath: '#/properties/yellow_low/type',
                          keyword: 'type',
                          params: { type: schema35.properties.yellow_low.type },
                          message: 'must be number,null',
                        },
                      ];
                      return false;
                    }
                    var valid0 = _errs10 === errors;
                  } else {
                    var valid0 = true;
                  }
                  if (valid0) {
                    if (data.red_low !== undefined) {
                      let data5 = data.red_low;
                      const _errs12 = errors;
                      if (!(typeof data5 == 'number' && isFinite(data5)) && data5 !== null) {
                        validate24.errors = [
                          {
                            instancePath: instancePath + '/red_low',
                            schemaPath: '#/properties/red_low/type',
                            keyword: 'type',
                            params: { type: schema35.properties.red_low.type },
                            message: 'must be number,null',
                          },
                        ];
                        return false;
                      }
                      var valid0 = _errs12 === errors;
                    } else {
                      var valid0 = true;
                    }
                    if (valid0) {
                      if (data.yellow_high !== undefined) {
                        let data6 = data.yellow_high;
                        const _errs14 = errors;
                        if (!(typeof data6 == 'number' && isFinite(data6)) && data6 !== null) {
                          validate24.errors = [
                            {
                              instancePath: instancePath + '/yellow_high',
                              schemaPath: '#/properties/yellow_high/type',
                              keyword: 'type',
                              params: { type: schema35.properties.yellow_high.type },
                              message: 'must be number,null',
                            },
                          ];
                          return false;
                        }
                        var valid0 = _errs14 === errors;
                      } else {
                        var valid0 = true;
                      }
                      if (valid0) {
                        if (data.red_high !== undefined) {
                          let data7 = data.red_high;
                          const _errs16 = errors;
                          if (!(typeof data7 == 'number' && isFinite(data7)) && data7 !== null) {
                            validate24.errors = [
                              {
                                instancePath: instancePath + '/red_high',
                                schemaPath: '#/properties/red_high/type',
                                keyword: 'type',
                                params: { type: schema35.properties.red_high.type },
                                message: 'must be number,null',
                              },
                            ];
                            return false;
                          }
                          var valid0 = _errs16 === errors;
                        } else {
                          var valid0 = true;
                        }
                        if (valid0) {
                          if (data.hysteresis !== undefined) {
                            let data8 = data.hysteresis;
                            const _errs18 = errors;
                            if (!(typeof data8 == 'number' && isFinite(data8))) {
                              validate24.errors = [
                                {
                                  instancePath: instancePath + '/hysteresis',
                                  schemaPath: '#/properties/hysteresis/type',
                                  keyword: 'type',
                                  params: { type: 'number' },
                                  message: 'must be number',
                                },
                              ];
                              return false;
                            }
                            var valid0 = _errs18 === errors;
                          } else {
                            var valid0 = true;
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    } else {
      validate24.errors = [
        {
          instancePath,
          schemaPath: '#/type',
          keyword: 'type',
          params: { type: 'object' },
          message: 'must be object',
        },
      ];
      return false;
    }
  }
  validate24.errors = vErrors;
  return errors === 0;
}
validate24.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
const schema37 = {
  title: 'Alarm',
  type: 'object',
  additionalProperties: false,
  required: [
    'id',
    'robot_id',
    'rule',
    'severity',
    'peak',
    'value',
    'message',
    'zone',
    'raised_at',
    'cleared_at',
    'acked_at',
    'acked_by',
    'incident_id',
  ],
  properties: {
    id: { type: 'string' },
    robot_id: { type: 'string' },
    rule: {
      title: 'AlarmRule',
      enum: [
        'BATTERY_LOW',
        'BATTERY_TEMP',
        'MOTOR_TEMP',
        'WIFI_WEAK',
        'LOCALIZATION',
        'OFFLINE',
        'STUCK',
        'ESTOP',
        'FAULT',
        'TASK_LATE',
        'NO_CHARGER',
      ],
    },
    severity: { $ref: '#/$defs/severity' },
    peak: { $ref: '#/$defs/severity' },
    value: {
      type: ['number', 'null'],
      description: 'Latest value of the measured channel; null for state rules',
    },
    message: { type: 'string' },
    zone: {
      type: ['string', 'null'],
      description: 'Zone where the robot was when the alarm was raised',
    },
    raised_at: { type: 'integer' },
    cleared_at: {
      type: ['integer', 'null'],
      description:
        'Set when the condition goes away; the alarm stays on the board until acknowledged',
    },
    acked_at: { type: ['integer', 'null'] },
    acked_by: { type: ['string', 'null'] },
    incident_id: { type: ['string', 'null'] },
  },
  description:
    'One alarm on the board. `severity` is the current level (the last one seen, if cleared); `peak` is the worst level since it was raised (latched). An alarm leaves the board once it is both cleared and acknowledged.',
};
const schema38 = { title: 'Severity', enum: ['yellow', 'red'] };
function validate26(
  data,
  { instancePath = '', parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate26.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (errors === 0) {
    if (data && typeof data == 'object' && !Array.isArray(data)) {
      let missing0;
      if (
        (data.id === undefined && (missing0 = 'id')) ||
        (data.robot_id === undefined && (missing0 = 'robot_id')) ||
        (data.rule === undefined && (missing0 = 'rule')) ||
        (data.severity === undefined && (missing0 = 'severity')) ||
        (data.peak === undefined && (missing0 = 'peak')) ||
        (data.value === undefined && (missing0 = 'value')) ||
        (data.message === undefined && (missing0 = 'message')) ||
        (data.zone === undefined && (missing0 = 'zone')) ||
        (data.raised_at === undefined && (missing0 = 'raised_at')) ||
        (data.cleared_at === undefined && (missing0 = 'cleared_at')) ||
        (data.acked_at === undefined && (missing0 = 'acked_at')) ||
        (data.acked_by === undefined && (missing0 = 'acked_by')) ||
        (data.incident_id === undefined && (missing0 = 'incident_id'))
      ) {
        validate26.errors = [
          {
            instancePath,
            schemaPath: '#/required',
            keyword: 'required',
            params: { missingProperty: missing0 },
            message: "must have required property '" + missing0 + "'",
          },
        ];
        return false;
      } else {
        const _errs1 = errors;
        for (const key0 in data) {
          if (!func1.call(schema37.properties, key0)) {
            validate26.errors = [
              {
                instancePath,
                schemaPath: '#/additionalProperties',
                keyword: 'additionalProperties',
                params: { additionalProperty: key0 },
                message: 'must NOT have additional properties',
              },
            ];
            return false;
            break;
          }
        }
        if (_errs1 === errors) {
          if (data.id !== undefined) {
            const _errs2 = errors;
            if (typeof data.id !== 'string') {
              validate26.errors = [
                {
                  instancePath: instancePath + '/id',
                  schemaPath: '#/properties/id/type',
                  keyword: 'type',
                  params: { type: 'string' },
                  message: 'must be string',
                },
              ];
              return false;
            }
            var valid0 = _errs2 === errors;
          } else {
            var valid0 = true;
          }
          if (valid0) {
            if (data.robot_id !== undefined) {
              const _errs4 = errors;
              if (typeof data.robot_id !== 'string') {
                validate26.errors = [
                  {
                    instancePath: instancePath + '/robot_id',
                    schemaPath: '#/properties/robot_id/type',
                    keyword: 'type',
                    params: { type: 'string' },
                    message: 'must be string',
                  },
                ];
                return false;
              }
              var valid0 = _errs4 === errors;
            } else {
              var valid0 = true;
            }
            if (valid0) {
              if (data.rule !== undefined) {
                let data2 = data.rule;
                const _errs6 = errors;
                if (!(
                  data2 === 'BATTERY_LOW' ||
                  data2 === 'BATTERY_TEMP' ||
                  data2 === 'MOTOR_TEMP' ||
                  data2 === 'WIFI_WEAK' ||
                  data2 === 'LOCALIZATION' ||
                  data2 === 'OFFLINE' ||
                  data2 === 'STUCK' ||
                  data2 === 'ESTOP' ||
                  data2 === 'FAULT' ||
                  data2 === 'TASK_LATE' ||
                  data2 === 'NO_CHARGER'
                )) {
                  validate26.errors = [
                    {
                      instancePath: instancePath + '/rule',
                      schemaPath: '#/properties/rule/enum',
                      keyword: 'enum',
                      params: { allowedValues: schema37.properties.rule.enum },
                      message: 'must be equal to one of the allowed values',
                    },
                  ];
                  return false;
                }
                var valid0 = _errs6 === errors;
              } else {
                var valid0 = true;
              }
              if (valid0) {
                if (data.severity !== undefined) {
                  let data3 = data.severity;
                  const _errs7 = errors;
                  if (!(data3 === 'yellow' || data3 === 'red')) {
                    validate26.errors = [
                      {
                        instancePath: instancePath + '/severity',
                        schemaPath: '#/$defs/severity/enum',
                        keyword: 'enum',
                        params: { allowedValues: schema38.enum },
                        message: 'must be equal to one of the allowed values',
                      },
                    ];
                    return false;
                  }
                  var valid0 = _errs7 === errors;
                } else {
                  var valid0 = true;
                }
                if (valid0) {
                  if (data.peak !== undefined) {
                    let data4 = data.peak;
                    const _errs9 = errors;
                    if (!(data4 === 'yellow' || data4 === 'red')) {
                      validate26.errors = [
                        {
                          instancePath: instancePath + '/peak',
                          schemaPath: '#/$defs/severity/enum',
                          keyword: 'enum',
                          params: { allowedValues: schema38.enum },
                          message: 'must be equal to one of the allowed values',
                        },
                      ];
                      return false;
                    }
                    var valid0 = _errs9 === errors;
                  } else {
                    var valid0 = true;
                  }
                  if (valid0) {
                    if (data.value !== undefined) {
                      let data5 = data.value;
                      const _errs11 = errors;
                      if (!(typeof data5 == 'number' && isFinite(data5)) && data5 !== null) {
                        validate26.errors = [
                          {
                            instancePath: instancePath + '/value',
                            schemaPath: '#/properties/value/type',
                            keyword: 'type',
                            params: { type: schema37.properties.value.type },
                            message: 'must be number,null',
                          },
                        ];
                        return false;
                      }
                      var valid0 = _errs11 === errors;
                    } else {
                      var valid0 = true;
                    }
                    if (valid0) {
                      if (data.message !== undefined) {
                        const _errs13 = errors;
                        if (typeof data.message !== 'string') {
                          validate26.errors = [
                            {
                              instancePath: instancePath + '/message',
                              schemaPath: '#/properties/message/type',
                              keyword: 'type',
                              params: { type: 'string' },
                              message: 'must be string',
                            },
                          ];
                          return false;
                        }
                        var valid0 = _errs13 === errors;
                      } else {
                        var valid0 = true;
                      }
                      if (valid0) {
                        if (data.zone !== undefined) {
                          let data7 = data.zone;
                          const _errs15 = errors;
                          if (typeof data7 !== 'string' && data7 !== null) {
                            validate26.errors = [
                              {
                                instancePath: instancePath + '/zone',
                                schemaPath: '#/properties/zone/type',
                                keyword: 'type',
                                params: { type: schema37.properties.zone.type },
                                message: 'must be string,null',
                              },
                            ];
                            return false;
                          }
                          var valid0 = _errs15 === errors;
                        } else {
                          var valid0 = true;
                        }
                        if (valid0) {
                          if (data.raised_at !== undefined) {
                            let data8 = data.raised_at;
                            const _errs17 = errors;
                            if (!(
                              typeof data8 == 'number' &&
                              !(data8 % 1) &&
                              !isNaN(data8) &&
                              isFinite(data8)
                            )) {
                              validate26.errors = [
                                {
                                  instancePath: instancePath + '/raised_at',
                                  schemaPath: '#/properties/raised_at/type',
                                  keyword: 'type',
                                  params: { type: 'integer' },
                                  message: 'must be integer',
                                },
                              ];
                              return false;
                            }
                            var valid0 = _errs17 === errors;
                          } else {
                            var valid0 = true;
                          }
                          if (valid0) {
                            if (data.cleared_at !== undefined) {
                              let data9 = data.cleared_at;
                              const _errs19 = errors;
                              if (
                                !(
                                  typeof data9 == 'number' &&
                                  !(data9 % 1) &&
                                  !isNaN(data9) &&
                                  isFinite(data9)
                                ) &&
                                data9 !== null
                              ) {
                                validate26.errors = [
                                  {
                                    instancePath: instancePath + '/cleared_at',
                                    schemaPath: '#/properties/cleared_at/type',
                                    keyword: 'type',
                                    params: { type: schema37.properties.cleared_at.type },
                                    message: 'must be integer,null',
                                  },
                                ];
                                return false;
                              }
                              var valid0 = _errs19 === errors;
                            } else {
                              var valid0 = true;
                            }
                            if (valid0) {
                              if (data.acked_at !== undefined) {
                                let data10 = data.acked_at;
                                const _errs21 = errors;
                                if (
                                  !(
                                    typeof data10 == 'number' &&
                                    !(data10 % 1) &&
                                    !isNaN(data10) &&
                                    isFinite(data10)
                                  ) &&
                                  data10 !== null
                                ) {
                                  validate26.errors = [
                                    {
                                      instancePath: instancePath + '/acked_at',
                                      schemaPath: '#/properties/acked_at/type',
                                      keyword: 'type',
                                      params: { type: schema37.properties.acked_at.type },
                                      message: 'must be integer,null',
                                    },
                                  ];
                                  return false;
                                }
                                var valid0 = _errs21 === errors;
                              } else {
                                var valid0 = true;
                              }
                              if (valid0) {
                                if (data.acked_by !== undefined) {
                                  let data11 = data.acked_by;
                                  const _errs23 = errors;
                                  if (typeof data11 !== 'string' && data11 !== null) {
                                    validate26.errors = [
                                      {
                                        instancePath: instancePath + '/acked_by',
                                        schemaPath: '#/properties/acked_by/type',
                                        keyword: 'type',
                                        params: { type: schema37.properties.acked_by.type },
                                        message: 'must be string,null',
                                      },
                                    ];
                                    return false;
                                  }
                                  var valid0 = _errs23 === errors;
                                } else {
                                  var valid0 = true;
                                }
                                if (valid0) {
                                  if (data.incident_id !== undefined) {
                                    let data12 = data.incident_id;
                                    const _errs25 = errors;
                                    if (typeof data12 !== 'string' && data12 !== null) {
                                      validate26.errors = [
                                        {
                                          instancePath: instancePath + '/incident_id',
                                          schemaPath: '#/properties/incident_id/type',
                                          keyword: 'type',
                                          params: { type: schema37.properties.incident_id.type },
                                          message: 'must be string,null',
                                        },
                                      ];
                                      return false;
                                    }
                                    var valid0 = _errs25 === errors;
                                  } else {
                                    var valid0 = true;
                                  }
                                }
                              }
                            }
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    } else {
      validate26.errors = [
        {
          instancePath,
          schemaPath: '#/type',
          keyword: 'type',
          params: { type: 'object' },
          message: 'must be object',
        },
      ];
      return false;
    }
  }
  validate26.errors = vErrors;
  return errors === 0;
}
validate26.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
const schema40 = {
  title: 'Incident',
  type: 'object',
  additionalProperties: false,
  required: [
    'id',
    'rule',
    'zone',
    'severity',
    'alarm_ids',
    'robot_ids',
    'suggested_cause',
    'opened_at',
    'updated_at',
  ],
  properties: {
    id: { type: 'string' },
    rule: { $ref: '#/$defs/alarm/properties/rule' },
    zone: { type: 'string' },
    severity: { $ref: '#/$defs/severity' },
    alarm_ids: { type: 'array', items: { type: 'string' } },
    robot_ids: { type: 'array', items: { type: 'string' } },
    suggested_cause: { type: 'string' },
    opened_at: { type: 'integer' },
    updated_at: { type: 'integer' },
  },
  description:
    'Alarms with the same rule in the same zone within 60 s, grouped as one problem. `severity` is the worst peak among its alarms.',
};
function validate28(
  data,
  { instancePath = '', parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate28.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (errors === 0) {
    if (data && typeof data == 'object' && !Array.isArray(data)) {
      let missing0;
      if (
        (data.id === undefined && (missing0 = 'id')) ||
        (data.rule === undefined && (missing0 = 'rule')) ||
        (data.zone === undefined && (missing0 = 'zone')) ||
        (data.severity === undefined && (missing0 = 'severity')) ||
        (data.alarm_ids === undefined && (missing0 = 'alarm_ids')) ||
        (data.robot_ids === undefined && (missing0 = 'robot_ids')) ||
        (data.suggested_cause === undefined && (missing0 = 'suggested_cause')) ||
        (data.opened_at === undefined && (missing0 = 'opened_at')) ||
        (data.updated_at === undefined && (missing0 = 'updated_at'))
      ) {
        validate28.errors = [
          {
            instancePath,
            schemaPath: '#/required',
            keyword: 'required',
            params: { missingProperty: missing0 },
            message: "must have required property '" + missing0 + "'",
          },
        ];
        return false;
      } else {
        const _errs1 = errors;
        for (const key0 in data) {
          if (!func1.call(schema40.properties, key0)) {
            validate28.errors = [
              {
                instancePath,
                schemaPath: '#/additionalProperties',
                keyword: 'additionalProperties',
                params: { additionalProperty: key0 },
                message: 'must NOT have additional properties',
              },
            ];
            return false;
            break;
          }
        }
        if (_errs1 === errors) {
          if (data.id !== undefined) {
            const _errs2 = errors;
            if (typeof data.id !== 'string') {
              validate28.errors = [
                {
                  instancePath: instancePath + '/id',
                  schemaPath: '#/properties/id/type',
                  keyword: 'type',
                  params: { type: 'string' },
                  message: 'must be string',
                },
              ];
              return false;
            }
            var valid0 = _errs2 === errors;
          } else {
            var valid0 = true;
          }
          if (valid0) {
            if (data.rule !== undefined) {
              let data1 = data.rule;
              const _errs4 = errors;
              if (!(
                data1 === 'BATTERY_LOW' ||
                data1 === 'BATTERY_TEMP' ||
                data1 === 'MOTOR_TEMP' ||
                data1 === 'WIFI_WEAK' ||
                data1 === 'LOCALIZATION' ||
                data1 === 'OFFLINE' ||
                data1 === 'STUCK' ||
                data1 === 'ESTOP' ||
                data1 === 'FAULT' ||
                data1 === 'TASK_LATE' ||
                data1 === 'NO_CHARGER'
              )) {
                validate28.errors = [
                  {
                    instancePath: instancePath + '/rule',
                    schemaPath: '#/$defs/alarm/properties/rule/enum',
                    keyword: 'enum',
                    params: { allowedValues: schema36.enum },
                    message: 'must be equal to one of the allowed values',
                  },
                ];
                return false;
              }
              var valid0 = _errs4 === errors;
            } else {
              var valid0 = true;
            }
            if (valid0) {
              if (data.zone !== undefined) {
                const _errs6 = errors;
                if (typeof data.zone !== 'string') {
                  validate28.errors = [
                    {
                      instancePath: instancePath + '/zone',
                      schemaPath: '#/properties/zone/type',
                      keyword: 'type',
                      params: { type: 'string' },
                      message: 'must be string',
                    },
                  ];
                  return false;
                }
                var valid0 = _errs6 === errors;
              } else {
                var valid0 = true;
              }
              if (valid0) {
                if (data.severity !== undefined) {
                  let data3 = data.severity;
                  const _errs8 = errors;
                  if (!(data3 === 'yellow' || data3 === 'red')) {
                    validate28.errors = [
                      {
                        instancePath: instancePath + '/severity',
                        schemaPath: '#/$defs/severity/enum',
                        keyword: 'enum',
                        params: { allowedValues: schema38.enum },
                        message: 'must be equal to one of the allowed values',
                      },
                    ];
                    return false;
                  }
                  var valid0 = _errs8 === errors;
                } else {
                  var valid0 = true;
                }
                if (valid0) {
                  if (data.alarm_ids !== undefined) {
                    let data4 = data.alarm_ids;
                    const _errs10 = errors;
                    if (errors === _errs10) {
                      if (Array.isArray(data4)) {
                        var valid3 = true;
                        const len0 = data4.length;
                        for (let i0 = 0; i0 < len0; i0++) {
                          const _errs12 = errors;
                          if (typeof data4[i0] !== 'string') {
                            validate28.errors = [
                              {
                                instancePath: instancePath + '/alarm_ids/' + i0,
                                schemaPath: '#/properties/alarm_ids/items/type',
                                keyword: 'type',
                                params: { type: 'string' },
                                message: 'must be string',
                              },
                            ];
                            return false;
                          }
                          var valid3 = _errs12 === errors;
                          if (!valid3) {
                            break;
                          }
                        }
                      } else {
                        validate28.errors = [
                          {
                            instancePath: instancePath + '/alarm_ids',
                            schemaPath: '#/properties/alarm_ids/type',
                            keyword: 'type',
                            params: { type: 'array' },
                            message: 'must be array',
                          },
                        ];
                        return false;
                      }
                    }
                    var valid0 = _errs10 === errors;
                  } else {
                    var valid0 = true;
                  }
                  if (valid0) {
                    if (data.robot_ids !== undefined) {
                      let data6 = data.robot_ids;
                      const _errs14 = errors;
                      if (errors === _errs14) {
                        if (Array.isArray(data6)) {
                          var valid4 = true;
                          const len1 = data6.length;
                          for (let i1 = 0; i1 < len1; i1++) {
                            const _errs16 = errors;
                            if (typeof data6[i1] !== 'string') {
                              validate28.errors = [
                                {
                                  instancePath: instancePath + '/robot_ids/' + i1,
                                  schemaPath: '#/properties/robot_ids/items/type',
                                  keyword: 'type',
                                  params: { type: 'string' },
                                  message: 'must be string',
                                },
                              ];
                              return false;
                            }
                            var valid4 = _errs16 === errors;
                            if (!valid4) {
                              break;
                            }
                          }
                        } else {
                          validate28.errors = [
                            {
                              instancePath: instancePath + '/robot_ids',
                              schemaPath: '#/properties/robot_ids/type',
                              keyword: 'type',
                              params: { type: 'array' },
                              message: 'must be array',
                            },
                          ];
                          return false;
                        }
                      }
                      var valid0 = _errs14 === errors;
                    } else {
                      var valid0 = true;
                    }
                    if (valid0) {
                      if (data.suggested_cause !== undefined) {
                        const _errs18 = errors;
                        if (typeof data.suggested_cause !== 'string') {
                          validate28.errors = [
                            {
                              instancePath: instancePath + '/suggested_cause',
                              schemaPath: '#/properties/suggested_cause/type',
                              keyword: 'type',
                              params: { type: 'string' },
                              message: 'must be string',
                            },
                          ];
                          return false;
                        }
                        var valid0 = _errs18 === errors;
                      } else {
                        var valid0 = true;
                      }
                      if (valid0) {
                        if (data.opened_at !== undefined) {
                          let data9 = data.opened_at;
                          const _errs20 = errors;
                          if (!(
                            typeof data9 == 'number' &&
                            !(data9 % 1) &&
                            !isNaN(data9) &&
                            isFinite(data9)
                          )) {
                            validate28.errors = [
                              {
                                instancePath: instancePath + '/opened_at',
                                schemaPath: '#/properties/opened_at/type',
                                keyword: 'type',
                                params: { type: 'integer' },
                                message: 'must be integer',
                              },
                            ];
                            return false;
                          }
                          var valid0 = _errs20 === errors;
                        } else {
                          var valid0 = true;
                        }
                        if (valid0) {
                          if (data.updated_at !== undefined) {
                            let data10 = data.updated_at;
                            const _errs22 = errors;
                            if (!(
                              typeof data10 == 'number' &&
                              !(data10 % 1) &&
                              !isNaN(data10) &&
                              isFinite(data10)
                            )) {
                              validate28.errors = [
                                {
                                  instancePath: instancePath + '/updated_at',
                                  schemaPath: '#/properties/updated_at/type',
                                  keyword: 'type',
                                  params: { type: 'integer' },
                                  message: 'must be integer',
                                },
                              ];
                              return false;
                            }
                            var valid0 = _errs22 === errors;
                          } else {
                            var valid0 = true;
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    } else {
      validate28.errors = [
        {
          instancePath,
          schemaPath: '#/type',
          keyword: 'type',
          params: { type: 'object' },
          message: 'must be object',
        },
      ];
      return false;
    }
  }
  validate28.errors = vErrors;
  return errors === 0;
}
validate28.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
const schema43 = {
  type: 'object',
  additionalProperties: false,
  required: ['auto_dispatch', 'workload', 'tasks', 'commands', 'chargers', 'charge_queue'],
  properties: {
    auto_dispatch: { type: 'boolean' },
    workload: { type: 'number', description: 'Generated order rate multiplier (1 = normal)' },
    tasks: {
      type: 'array',
      items: { $ref: 'task.schema.json' },
      description: 'Queued and active tasks, plus those finished in the last 10 minutes',
    },
    commands: {
      type: 'array',
      items: { $ref: '#/$defs/command' },
      description: 'The most recent commands, newest first',
    },
    chargers: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'robot_id'],
        properties: { id: { type: 'string' }, robot_id: { type: ['string', 'null'] } },
      },
    },
    charge_queue: {
      type: 'array',
      items: { type: 'string' },
      description: 'Robots waiting for a free charger, lowest battery first',
    },
  },
  title: 'DispatchState',
};
const schema47 = {
  type: 'object',
  additionalProperties: false,
  required: [
    'id',
    'robot_id',
    'kind',
    'status',
    'reason',
    'operator',
    'task_id',
    'issued_at',
    'updated_at',
  ],
  properties: {
    id: { type: 'string', pattern: '^C-[0-9]{4,}$' },
    robot_id: { type: 'string', pattern: '^(AMR|HUM)-[0-9]{2,3}$' },
    kind: {
      enum: [
        'ASSIGN_TASK',
        'PAUSE',
        'RESUME',
        'RETURN_TO_DOCK',
        'CANCEL_TASK',
        'ESTOP',
        'CLEAR_ESTOP',
      ],
    },
    status: {
      title: 'CommandStatus',
      enum: ['issued', 'delivered', 'accepted', 'rejected', 'timed_out'],
      description:
        'issued: sent; delivered: the broker has it; accepted / rejected: the robot answered; timed_out: no answer in 10 s',
    },
    reason: { type: ['string', 'null'] },
    operator: { type: 'string', description: 'Operator name, or dispatcher' },
    task_id: { type: ['string', 'null'] },
    issued_at: { type: 'integer' },
    updated_at: { type: 'integer' },
  },
  title: 'CommandRecord',
};
const schema44 = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: 'https://rfcc.local/schemas/task.schema.json',
  title: 'Task',
  description:
    'A unit of work, as the console sees it (WebSocket dispatch messages and the task API). Lifecycle: queued -> assigned (command sent) -> in_progress (robot accepted) -> done | failed | cancelled. A task whose robot faults, goes offline or rejects it goes back to queued.',
  type: 'object',
  additionalProperties: false,
  required: [
    'id',
    'kind',
    'priority',
    'status',
    'version',
    'robot_id',
    'pickup',
    'dropoff',
    'work_s',
    'estimate_s',
    'created_at',
    'assigned_at',
    'started_at',
    'finished_at',
    'created_by',
    'requeues',
    'reason',
  ],
  properties: {
    id: { type: 'string', pattern: '^T-[0-9]{4,}$' },
    kind: {
      title: 'TaskKind',
      enum: ['PICK', 'MOVE_TOTE', 'CHARGE'],
      description:
        'PICK: humanoid picks items at a shelf and takes them to a pick station. MOVE_TOTE: AMR takes a tote from a shelf to a pack station. CHARGE: created by the dispatcher.',
    },
    priority: { title: 'TaskPriority', enum: ['P1', 'P2', 'P3'] },
    status: {
      title: 'TaskStatus',
      enum: ['queued', 'assigned', 'in_progress', 'done', 'failed', 'cancelled'],
    },
    version: {
      type: 'integer',
      minimum: 1,
      description:
        "Bumped on every change. Operator actions send the version they saw, so a stale click is refused instead of overwriting someone else's change.",
    },
    robot_id: { anyOf: [{ type: 'string', pattern: '^(AMR|HUM)-[0-9]{2,3}$' }, { type: 'null' }] },
    pickup: {
      anyOf: [{ $ref: '#/$defs/location' }, { type: 'null' }],
      description: 'Where the work happens (null for CHARGE)',
    },
    dropoff: {
      $ref: '#/$defs/location',
      description: 'Where it ends: a pick or pack station, or a charger',
    },
    work_s: { type: 'number', minimum: 0, description: 'Seconds of work at the pickup' },
    estimate_s: {
      type: ['number', 'null'],
      minimum: 0,
      description: 'Estimated duration from assignment, set when assigned',
    },
    created_at: { type: 'integer' },
    assigned_at: { type: ['integer', 'null'] },
    started_at: { type: ['integer', 'null'] },
    finished_at: { type: ['integer', 'null'] },
    created_by: { type: 'string', description: 'generator, dispatcher, or an operator name' },
    requeues: { type: 'integer', minimum: 0, description: 'Times it went back to the queue' },
    reason: {
      type: ['string', 'null'],
      description: 'Why it failed, was cancelled or last went back to the queue',
    },
  },
  $defs: {
    location: {
      type: 'object',
      additionalProperties: false,
      required: ['label', 'x', 'y'],
      properties: {
        label: {
          type: 'string',
          description: 'Station id or shelf location, e.g. PS-2 or A-R3 @ 14',
        },
        x: { type: 'number', description: 'm, centre of the cell' },
        y: { type: 'number', description: 'm' },
      },
    },
  },
};
const schema45 = {
  type: 'object',
  additionalProperties: false,
  required: ['label', 'x', 'y'],
  properties: {
    label: { type: 'string', description: 'Station id or shelf location, e.g. PS-2 or A-R3 @ 14' },
    x: { type: 'number', description: 'm, centre of the cell' },
    y: { type: 'number', description: 'm' },
  },
};
const pattern6 = new RegExp('^T-[0-9]{4,}$', 'u');
function validate31(
  data,
  { instancePath = '', parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="https://rfcc.local/schemas/task.schema.json" */ let vErrors = null;
  let errors = 0;
  const evaluated0 = validate31.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (errors === 0) {
    if (data && typeof data == 'object' && !Array.isArray(data)) {
      let missing0;
      if (
        (data.id === undefined && (missing0 = 'id')) ||
        (data.kind === undefined && (missing0 = 'kind')) ||
        (data.priority === undefined && (missing0 = 'priority')) ||
        (data.status === undefined && (missing0 = 'status')) ||
        (data.version === undefined && (missing0 = 'version')) ||
        (data.robot_id === undefined && (missing0 = 'robot_id')) ||
        (data.pickup === undefined && (missing0 = 'pickup')) ||
        (data.dropoff === undefined && (missing0 = 'dropoff')) ||
        (data.work_s === undefined && (missing0 = 'work_s')) ||
        (data.estimate_s === undefined && (missing0 = 'estimate_s')) ||
        (data.created_at === undefined && (missing0 = 'created_at')) ||
        (data.assigned_at === undefined && (missing0 = 'assigned_at')) ||
        (data.started_at === undefined && (missing0 = 'started_at')) ||
        (data.finished_at === undefined && (missing0 = 'finished_at')) ||
        (data.created_by === undefined && (missing0 = 'created_by')) ||
        (data.requeues === undefined && (missing0 = 'requeues')) ||
        (data.reason === undefined && (missing0 = 'reason'))
      ) {
        validate31.errors = [
          {
            instancePath,
            schemaPath: '#/required',
            keyword: 'required',
            params: { missingProperty: missing0 },
            message: "must have required property '" + missing0 + "'",
          },
        ];
        return false;
      } else {
        const _errs1 = errors;
        for (const key0 in data) {
          if (!func1.call(schema44.properties, key0)) {
            validate31.errors = [
              {
                instancePath,
                schemaPath: '#/additionalProperties',
                keyword: 'additionalProperties',
                params: { additionalProperty: key0 },
                message: 'must NOT have additional properties',
              },
            ];
            return false;
            break;
          }
        }
        if (_errs1 === errors) {
          if (data.id !== undefined) {
            let data0 = data.id;
            const _errs2 = errors;
            if (errors === _errs2) {
              if (typeof data0 === 'string') {
                if (!pattern6.test(data0)) {
                  validate31.errors = [
                    {
                      instancePath: instancePath + '/id',
                      schemaPath: '#/properties/id/pattern',
                      keyword: 'pattern',
                      params: { pattern: '^T-[0-9]{4,}$' },
                      message: 'must match pattern "' + '^T-[0-9]{4,}$' + '"',
                    },
                  ];
                  return false;
                }
              } else {
                validate31.errors = [
                  {
                    instancePath: instancePath + '/id',
                    schemaPath: '#/properties/id/type',
                    keyword: 'type',
                    params: { type: 'string' },
                    message: 'must be string',
                  },
                ];
                return false;
              }
            }
            var valid0 = _errs2 === errors;
          } else {
            var valid0 = true;
          }
          if (valid0) {
            if (data.kind !== undefined) {
              let data1 = data.kind;
              const _errs4 = errors;
              if (!(data1 === 'PICK' || data1 === 'MOVE_TOTE' || data1 === 'CHARGE')) {
                validate31.errors = [
                  {
                    instancePath: instancePath + '/kind',
                    schemaPath: '#/properties/kind/enum',
                    keyword: 'enum',
                    params: { allowedValues: schema44.properties.kind.enum },
                    message: 'must be equal to one of the allowed values',
                  },
                ];
                return false;
              }
              var valid0 = _errs4 === errors;
            } else {
              var valid0 = true;
            }
            if (valid0) {
              if (data.priority !== undefined) {
                let data2 = data.priority;
                const _errs5 = errors;
                if (!(data2 === 'P1' || data2 === 'P2' || data2 === 'P3')) {
                  validate31.errors = [
                    {
                      instancePath: instancePath + '/priority',
                      schemaPath: '#/properties/priority/enum',
                      keyword: 'enum',
                      params: { allowedValues: schema44.properties.priority.enum },
                      message: 'must be equal to one of the allowed values',
                    },
                  ];
                  return false;
                }
                var valid0 = _errs5 === errors;
              } else {
                var valid0 = true;
              }
              if (valid0) {
                if (data.status !== undefined) {
                  let data3 = data.status;
                  const _errs6 = errors;
                  if (!(
                    data3 === 'queued' ||
                    data3 === 'assigned' ||
                    data3 === 'in_progress' ||
                    data3 === 'done' ||
                    data3 === 'failed' ||
                    data3 === 'cancelled'
                  )) {
                    validate31.errors = [
                      {
                        instancePath: instancePath + '/status',
                        schemaPath: '#/properties/status/enum',
                        keyword: 'enum',
                        params: { allowedValues: schema44.properties.status.enum },
                        message: 'must be equal to one of the allowed values',
                      },
                    ];
                    return false;
                  }
                  var valid0 = _errs6 === errors;
                } else {
                  var valid0 = true;
                }
                if (valid0) {
                  if (data.version !== undefined) {
                    let data4 = data.version;
                    const _errs7 = errors;
                    if (!(
                      typeof data4 == 'number' &&
                      !(data4 % 1) &&
                      !isNaN(data4) &&
                      isFinite(data4)
                    )) {
                      validate31.errors = [
                        {
                          instancePath: instancePath + '/version',
                          schemaPath: '#/properties/version/type',
                          keyword: 'type',
                          params: { type: 'integer' },
                          message: 'must be integer',
                        },
                      ];
                      return false;
                    }
                    if (errors === _errs7) {
                      if (typeof data4 == 'number' && isFinite(data4)) {
                        if (data4 < 1 || isNaN(data4)) {
                          validate31.errors = [
                            {
                              instancePath: instancePath + '/version',
                              schemaPath: '#/properties/version/minimum',
                              keyword: 'minimum',
                              params: { comparison: '>=', limit: 1 },
                              message: 'must be >= 1',
                            },
                          ];
                          return false;
                        }
                      }
                    }
                    var valid0 = _errs7 === errors;
                  } else {
                    var valid0 = true;
                  }
                  if (valid0) {
                    if (data.robot_id !== undefined) {
                      let data5 = data.robot_id;
                      const _errs9 = errors;
                      const _errs10 = errors;
                      let valid1 = false;
                      const _errs11 = errors;
                      if (errors === _errs11) {
                        if (typeof data5 === 'string') {
                          if (!pattern4.test(data5)) {
                            const err0 = {
                              instancePath: instancePath + '/robot_id',
                              schemaPath: '#/properties/robot_id/anyOf/0/pattern',
                              keyword: 'pattern',
                              params: { pattern: '^(AMR|HUM)-[0-9]{2,3}$' },
                              message: 'must match pattern "' + '^(AMR|HUM)-[0-9]{2,3}$' + '"',
                            };
                            if (vErrors === null) {
                              vErrors = [err0];
                            } else {
                              vErrors.push(err0);
                            }
                            errors++;
                          }
                        } else {
                          const err1 = {
                            instancePath: instancePath + '/robot_id',
                            schemaPath: '#/properties/robot_id/anyOf/0/type',
                            keyword: 'type',
                            params: { type: 'string' },
                            message: 'must be string',
                          };
                          if (vErrors === null) {
                            vErrors = [err1];
                          } else {
                            vErrors.push(err1);
                          }
                          errors++;
                        }
                      }
                      var _valid0 = _errs11 === errors;
                      valid1 = valid1 || _valid0;
                      const _errs13 = errors;
                      if (data5 !== null) {
                        const err2 = {
                          instancePath: instancePath + '/robot_id',
                          schemaPath: '#/properties/robot_id/anyOf/1/type',
                          keyword: 'type',
                          params: { type: 'null' },
                          message: 'must be null',
                        };
                        if (vErrors === null) {
                          vErrors = [err2];
                        } else {
                          vErrors.push(err2);
                        }
                        errors++;
                      }
                      var _valid0 = _errs13 === errors;
                      valid1 = valid1 || _valid0;
                      if (!valid1) {
                        const err3 = {
                          instancePath: instancePath + '/robot_id',
                          schemaPath: '#/properties/robot_id/anyOf',
                          keyword: 'anyOf',
                          params: {},
                          message: 'must match a schema in anyOf',
                        };
                        if (vErrors === null) {
                          vErrors = [err3];
                        } else {
                          vErrors.push(err3);
                        }
                        errors++;
                        validate31.errors = vErrors;
                        return false;
                      } else {
                        errors = _errs10;
                        if (vErrors !== null) {
                          if (_errs10) {
                            vErrors.length = _errs10;
                          } else {
                            vErrors = null;
                          }
                        }
                      }
                      var valid0 = _errs9 === errors;
                    } else {
                      var valid0 = true;
                    }
                    if (valid0) {
                      if (data.pickup !== undefined) {
                        let data6 = data.pickup;
                        const _errs15 = errors;
                        const _errs16 = errors;
                        let valid2 = false;
                        const _errs17 = errors;
                        const _errs18 = errors;
                        if (errors === _errs18) {
                          if (data6 && typeof data6 == 'object' && !Array.isArray(data6)) {
                            let missing1;
                            if (
                              (data6.label === undefined && (missing1 = 'label')) ||
                              (data6.x === undefined && (missing1 = 'x')) ||
                              (data6.y === undefined && (missing1 = 'y'))
                            ) {
                              const err4 = {
                                instancePath: instancePath + '/pickup',
                                schemaPath: '#/$defs/location/required',
                                keyword: 'required',
                                params: { missingProperty: missing1 },
                                message: "must have required property '" + missing1 + "'",
                              };
                              if (vErrors === null) {
                                vErrors = [err4];
                              } else {
                                vErrors.push(err4);
                              }
                              errors++;
                            } else {
                              const _errs20 = errors;
                              for (const key1 in data6) {
                                if (!(key1 === 'label' || key1 === 'x' || key1 === 'y')) {
                                  const err5 = {
                                    instancePath: instancePath + '/pickup',
                                    schemaPath: '#/$defs/location/additionalProperties',
                                    keyword: 'additionalProperties',
                                    params: { additionalProperty: key1 },
                                    message: 'must NOT have additional properties',
                                  };
                                  if (vErrors === null) {
                                    vErrors = [err5];
                                  } else {
                                    vErrors.push(err5);
                                  }
                                  errors++;
                                  break;
                                }
                              }
                              if (_errs20 === errors) {
                                if (data6.label !== undefined) {
                                  const _errs21 = errors;
                                  if (typeof data6.label !== 'string') {
                                    const err6 = {
                                      instancePath: instancePath + '/pickup/label',
                                      schemaPath: '#/$defs/location/properties/label/type',
                                      keyword: 'type',
                                      params: { type: 'string' },
                                      message: 'must be string',
                                    };
                                    if (vErrors === null) {
                                      vErrors = [err6];
                                    } else {
                                      vErrors.push(err6);
                                    }
                                    errors++;
                                  }
                                  var valid4 = _errs21 === errors;
                                } else {
                                  var valid4 = true;
                                }
                                if (valid4) {
                                  if (data6.x !== undefined) {
                                    let data8 = data6.x;
                                    const _errs23 = errors;
                                    if (!(typeof data8 == 'number' && isFinite(data8))) {
                                      const err7 = {
                                        instancePath: instancePath + '/pickup/x',
                                        schemaPath: '#/$defs/location/properties/x/type',
                                        keyword: 'type',
                                        params: { type: 'number' },
                                        message: 'must be number',
                                      };
                                      if (vErrors === null) {
                                        vErrors = [err7];
                                      } else {
                                        vErrors.push(err7);
                                      }
                                      errors++;
                                    }
                                    var valid4 = _errs23 === errors;
                                  } else {
                                    var valid4 = true;
                                  }
                                  if (valid4) {
                                    if (data6.y !== undefined) {
                                      let data9 = data6.y;
                                      const _errs25 = errors;
                                      if (!(typeof data9 == 'number' && isFinite(data9))) {
                                        const err8 = {
                                          instancePath: instancePath + '/pickup/y',
                                          schemaPath: '#/$defs/location/properties/y/type',
                                          keyword: 'type',
                                          params: { type: 'number' },
                                          message: 'must be number',
                                        };
                                        if (vErrors === null) {
                                          vErrors = [err8];
                                        } else {
                                          vErrors.push(err8);
                                        }
                                        errors++;
                                      }
                                      var valid4 = _errs25 === errors;
                                    } else {
                                      var valid4 = true;
                                    }
                                  }
                                }
                              }
                            }
                          } else {
                            const err9 = {
                              instancePath: instancePath + '/pickup',
                              schemaPath: '#/$defs/location/type',
                              keyword: 'type',
                              params: { type: 'object' },
                              message: 'must be object',
                            };
                            if (vErrors === null) {
                              vErrors = [err9];
                            } else {
                              vErrors.push(err9);
                            }
                            errors++;
                          }
                        }
                        var _valid1 = _errs17 === errors;
                        valid2 = valid2 || _valid1;
                        const _errs27 = errors;
                        if (data6 !== null) {
                          const err10 = {
                            instancePath: instancePath + '/pickup',
                            schemaPath: '#/properties/pickup/anyOf/1/type',
                            keyword: 'type',
                            params: { type: 'null' },
                            message: 'must be null',
                          };
                          if (vErrors === null) {
                            vErrors = [err10];
                          } else {
                            vErrors.push(err10);
                          }
                          errors++;
                        }
                        var _valid1 = _errs27 === errors;
                        valid2 = valid2 || _valid1;
                        if (!valid2) {
                          const err11 = {
                            instancePath: instancePath + '/pickup',
                            schemaPath: '#/properties/pickup/anyOf',
                            keyword: 'anyOf',
                            params: {},
                            message: 'must match a schema in anyOf',
                          };
                          if (vErrors === null) {
                            vErrors = [err11];
                          } else {
                            vErrors.push(err11);
                          }
                          errors++;
                          validate31.errors = vErrors;
                          return false;
                        } else {
                          errors = _errs16;
                          if (vErrors !== null) {
                            if (_errs16) {
                              vErrors.length = _errs16;
                            } else {
                              vErrors = null;
                            }
                          }
                        }
                        var valid0 = _errs15 === errors;
                      } else {
                        var valid0 = true;
                      }
                      if (valid0) {
                        if (data.dropoff !== undefined) {
                          let data10 = data.dropoff;
                          const _errs29 = errors;
                          const _errs30 = errors;
                          if (errors === _errs30) {
                            if (data10 && typeof data10 == 'object' && !Array.isArray(data10)) {
                              let missing2;
                              if (
                                (data10.label === undefined && (missing2 = 'label')) ||
                                (data10.x === undefined && (missing2 = 'x')) ||
                                (data10.y === undefined && (missing2 = 'y'))
                              ) {
                                validate31.errors = [
                                  {
                                    instancePath: instancePath + '/dropoff',
                                    schemaPath: '#/$defs/location/required',
                                    keyword: 'required',
                                    params: { missingProperty: missing2 },
                                    message: "must have required property '" + missing2 + "'",
                                  },
                                ];
                                return false;
                              } else {
                                const _errs32 = errors;
                                for (const key2 in data10) {
                                  if (!(key2 === 'label' || key2 === 'x' || key2 === 'y')) {
                                    validate31.errors = [
                                      {
                                        instancePath: instancePath + '/dropoff',
                                        schemaPath: '#/$defs/location/additionalProperties',
                                        keyword: 'additionalProperties',
                                        params: { additionalProperty: key2 },
                                        message: 'must NOT have additional properties',
                                      },
                                    ];
                                    return false;
                                    break;
                                  }
                                }
                                if (_errs32 === errors) {
                                  if (data10.label !== undefined) {
                                    const _errs33 = errors;
                                    if (typeof data10.label !== 'string') {
                                      validate31.errors = [
                                        {
                                          instancePath: instancePath + '/dropoff/label',
                                          schemaPath: '#/$defs/location/properties/label/type',
                                          keyword: 'type',
                                          params: { type: 'string' },
                                          message: 'must be string',
                                        },
                                      ];
                                      return false;
                                    }
                                    var valid6 = _errs33 === errors;
                                  } else {
                                    var valid6 = true;
                                  }
                                  if (valid6) {
                                    if (data10.x !== undefined) {
                                      let data12 = data10.x;
                                      const _errs35 = errors;
                                      if (!(typeof data12 == 'number' && isFinite(data12))) {
                                        validate31.errors = [
                                          {
                                            instancePath: instancePath + '/dropoff/x',
                                            schemaPath: '#/$defs/location/properties/x/type',
                                            keyword: 'type',
                                            params: { type: 'number' },
                                            message: 'must be number',
                                          },
                                        ];
                                        return false;
                                      }
                                      var valid6 = _errs35 === errors;
                                    } else {
                                      var valid6 = true;
                                    }
                                    if (valid6) {
                                      if (data10.y !== undefined) {
                                        let data13 = data10.y;
                                        const _errs37 = errors;
                                        if (!(typeof data13 == 'number' && isFinite(data13))) {
                                          validate31.errors = [
                                            {
                                              instancePath: instancePath + '/dropoff/y',
                                              schemaPath: '#/$defs/location/properties/y/type',
                                              keyword: 'type',
                                              params: { type: 'number' },
                                              message: 'must be number',
                                            },
                                          ];
                                          return false;
                                        }
                                        var valid6 = _errs37 === errors;
                                      } else {
                                        var valid6 = true;
                                      }
                                    }
                                  }
                                }
                              }
                            } else {
                              validate31.errors = [
                                {
                                  instancePath: instancePath + '/dropoff',
                                  schemaPath: '#/$defs/location/type',
                                  keyword: 'type',
                                  params: { type: 'object' },
                                  message: 'must be object',
                                },
                              ];
                              return false;
                            }
                          }
                          var valid0 = _errs29 === errors;
                        } else {
                          var valid0 = true;
                        }
                        if (valid0) {
                          if (data.work_s !== undefined) {
                            let data14 = data.work_s;
                            const _errs39 = errors;
                            if (errors === _errs39) {
                              if (typeof data14 == 'number' && isFinite(data14)) {
                                if (data14 < 0 || isNaN(data14)) {
                                  validate31.errors = [
                                    {
                                      instancePath: instancePath + '/work_s',
                                      schemaPath: '#/properties/work_s/minimum',
                                      keyword: 'minimum',
                                      params: { comparison: '>=', limit: 0 },
                                      message: 'must be >= 0',
                                    },
                                  ];
                                  return false;
                                }
                              } else {
                                validate31.errors = [
                                  {
                                    instancePath: instancePath + '/work_s',
                                    schemaPath: '#/properties/work_s/type',
                                    keyword: 'type',
                                    params: { type: 'number' },
                                    message: 'must be number',
                                  },
                                ];
                                return false;
                              }
                            }
                            var valid0 = _errs39 === errors;
                          } else {
                            var valid0 = true;
                          }
                          if (valid0) {
                            if (data.estimate_s !== undefined) {
                              let data15 = data.estimate_s;
                              const _errs41 = errors;
                              if (
                                !(typeof data15 == 'number' && isFinite(data15)) &&
                                data15 !== null
                              ) {
                                validate31.errors = [
                                  {
                                    instancePath: instancePath + '/estimate_s',
                                    schemaPath: '#/properties/estimate_s/type',
                                    keyword: 'type',
                                    params: { type: schema44.properties.estimate_s.type },
                                    message: 'must be number,null',
                                  },
                                ];
                                return false;
                              }
                              if (errors === _errs41) {
                                if (typeof data15 == 'number' && isFinite(data15)) {
                                  if (data15 < 0 || isNaN(data15)) {
                                    validate31.errors = [
                                      {
                                        instancePath: instancePath + '/estimate_s',
                                        schemaPath: '#/properties/estimate_s/minimum',
                                        keyword: 'minimum',
                                        params: { comparison: '>=', limit: 0 },
                                        message: 'must be >= 0',
                                      },
                                    ];
                                    return false;
                                  }
                                }
                              }
                              var valid0 = _errs41 === errors;
                            } else {
                              var valid0 = true;
                            }
                            if (valid0) {
                              if (data.created_at !== undefined) {
                                let data16 = data.created_at;
                                const _errs43 = errors;
                                if (!(
                                  typeof data16 == 'number' &&
                                  !(data16 % 1) &&
                                  !isNaN(data16) &&
                                  isFinite(data16)
                                )) {
                                  validate31.errors = [
                                    {
                                      instancePath: instancePath + '/created_at',
                                      schemaPath: '#/properties/created_at/type',
                                      keyword: 'type',
                                      params: { type: 'integer' },
                                      message: 'must be integer',
                                    },
                                  ];
                                  return false;
                                }
                                var valid0 = _errs43 === errors;
                              } else {
                                var valid0 = true;
                              }
                              if (valid0) {
                                if (data.assigned_at !== undefined) {
                                  let data17 = data.assigned_at;
                                  const _errs45 = errors;
                                  if (
                                    !(
                                      typeof data17 == 'number' &&
                                      !(data17 % 1) &&
                                      !isNaN(data17) &&
                                      isFinite(data17)
                                    ) &&
                                    data17 !== null
                                  ) {
                                    validate31.errors = [
                                      {
                                        instancePath: instancePath + '/assigned_at',
                                        schemaPath: '#/properties/assigned_at/type',
                                        keyword: 'type',
                                        params: { type: schema44.properties.assigned_at.type },
                                        message: 'must be integer,null',
                                      },
                                    ];
                                    return false;
                                  }
                                  var valid0 = _errs45 === errors;
                                } else {
                                  var valid0 = true;
                                }
                                if (valid0) {
                                  if (data.started_at !== undefined) {
                                    let data18 = data.started_at;
                                    const _errs47 = errors;
                                    if (
                                      !(
                                        typeof data18 == 'number' &&
                                        !(data18 % 1) &&
                                        !isNaN(data18) &&
                                        isFinite(data18)
                                      ) &&
                                      data18 !== null
                                    ) {
                                      validate31.errors = [
                                        {
                                          instancePath: instancePath + '/started_at',
                                          schemaPath: '#/properties/started_at/type',
                                          keyword: 'type',
                                          params: { type: schema44.properties.started_at.type },
                                          message: 'must be integer,null',
                                        },
                                      ];
                                      return false;
                                    }
                                    var valid0 = _errs47 === errors;
                                  } else {
                                    var valid0 = true;
                                  }
                                  if (valid0) {
                                    if (data.finished_at !== undefined) {
                                      let data19 = data.finished_at;
                                      const _errs49 = errors;
                                      if (
                                        !(
                                          typeof data19 == 'number' &&
                                          !(data19 % 1) &&
                                          !isNaN(data19) &&
                                          isFinite(data19)
                                        ) &&
                                        data19 !== null
                                      ) {
                                        validate31.errors = [
                                          {
                                            instancePath: instancePath + '/finished_at',
                                            schemaPath: '#/properties/finished_at/type',
                                            keyword: 'type',
                                            params: { type: schema44.properties.finished_at.type },
                                            message: 'must be integer,null',
                                          },
                                        ];
                                        return false;
                                      }
                                      var valid0 = _errs49 === errors;
                                    } else {
                                      var valid0 = true;
                                    }
                                    if (valid0) {
                                      if (data.created_by !== undefined) {
                                        const _errs51 = errors;
                                        if (typeof data.created_by !== 'string') {
                                          validate31.errors = [
                                            {
                                              instancePath: instancePath + '/created_by',
                                              schemaPath: '#/properties/created_by/type',
                                              keyword: 'type',
                                              params: { type: 'string' },
                                              message: 'must be string',
                                            },
                                          ];
                                          return false;
                                        }
                                        var valid0 = _errs51 === errors;
                                      } else {
                                        var valid0 = true;
                                      }
                                      if (valid0) {
                                        if (data.requeues !== undefined) {
                                          let data21 = data.requeues;
                                          const _errs53 = errors;
                                          if (!(
                                            typeof data21 == 'number' &&
                                            !(data21 % 1) &&
                                            !isNaN(data21) &&
                                            isFinite(data21)
                                          )) {
                                            validate31.errors = [
                                              {
                                                instancePath: instancePath + '/requeues',
                                                schemaPath: '#/properties/requeues/type',
                                                keyword: 'type',
                                                params: { type: 'integer' },
                                                message: 'must be integer',
                                              },
                                            ];
                                            return false;
                                          }
                                          if (errors === _errs53) {
                                            if (typeof data21 == 'number' && isFinite(data21)) {
                                              if (data21 < 0 || isNaN(data21)) {
                                                validate31.errors = [
                                                  {
                                                    instancePath: instancePath + '/requeues',
                                                    schemaPath: '#/properties/requeues/minimum',
                                                    keyword: 'minimum',
                                                    params: { comparison: '>=', limit: 0 },
                                                    message: 'must be >= 0',
                                                  },
                                                ];
                                                return false;
                                              }
                                            }
                                          }
                                          var valid0 = _errs53 === errors;
                                        } else {
                                          var valid0 = true;
                                        }
                                        if (valid0) {
                                          if (data.reason !== undefined) {
                                            let data22 = data.reason;
                                            const _errs55 = errors;
                                            if (typeof data22 !== 'string' && data22 !== null) {
                                              validate31.errors = [
                                                {
                                                  instancePath: instancePath + '/reason',
                                                  schemaPath: '#/properties/reason/type',
                                                  keyword: 'type',
                                                  params: { type: schema44.properties.reason.type },
                                                  message: 'must be string,null',
                                                },
                                              ];
                                              return false;
                                            }
                                            var valid0 = _errs55 === errors;
                                          } else {
                                            var valid0 = true;
                                          }
                                        }
                                      }
                                    }
                                  }
                                }
                              }
                            }
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    } else {
      validate31.errors = [
        {
          instancePath,
          schemaPath: '#/type',
          keyword: 'type',
          params: { type: 'object' },
          message: 'must be object',
        },
      ];
      return false;
    }
  }
  validate31.errors = vErrors;
  return errors === 0;
}
validate31.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
const pattern8 = new RegExp('^C-[0-9]{4,}$', 'u');
function validate30(
  data,
  { instancePath = '', parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate30.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (errors === 0) {
    if (data && typeof data == 'object' && !Array.isArray(data)) {
      let missing0;
      if (
        (data.auto_dispatch === undefined && (missing0 = 'auto_dispatch')) ||
        (data.workload === undefined && (missing0 = 'workload')) ||
        (data.tasks === undefined && (missing0 = 'tasks')) ||
        (data.commands === undefined && (missing0 = 'commands')) ||
        (data.chargers === undefined && (missing0 = 'chargers')) ||
        (data.charge_queue === undefined && (missing0 = 'charge_queue'))
      ) {
        validate30.errors = [
          {
            instancePath,
            schemaPath: '#/required',
            keyword: 'required',
            params: { missingProperty: missing0 },
            message: "must have required property '" + missing0 + "'",
          },
        ];
        return false;
      } else {
        const _errs1 = errors;
        for (const key0 in data) {
          if (!(
            key0 === 'auto_dispatch' ||
            key0 === 'workload' ||
            key0 === 'tasks' ||
            key0 === 'commands' ||
            key0 === 'chargers' ||
            key0 === 'charge_queue'
          )) {
            validate30.errors = [
              {
                instancePath,
                schemaPath: '#/additionalProperties',
                keyword: 'additionalProperties',
                params: { additionalProperty: key0 },
                message: 'must NOT have additional properties',
              },
            ];
            return false;
            break;
          }
        }
        if (_errs1 === errors) {
          if (data.auto_dispatch !== undefined) {
            const _errs2 = errors;
            if (typeof data.auto_dispatch !== 'boolean') {
              validate30.errors = [
                {
                  instancePath: instancePath + '/auto_dispatch',
                  schemaPath: '#/properties/auto_dispatch/type',
                  keyword: 'type',
                  params: { type: 'boolean' },
                  message: 'must be boolean',
                },
              ];
              return false;
            }
            var valid0 = _errs2 === errors;
          } else {
            var valid0 = true;
          }
          if (valid0) {
            if (data.workload !== undefined) {
              let data1 = data.workload;
              const _errs4 = errors;
              if (!(typeof data1 == 'number' && isFinite(data1))) {
                validate30.errors = [
                  {
                    instancePath: instancePath + '/workload',
                    schemaPath: '#/properties/workload/type',
                    keyword: 'type',
                    params: { type: 'number' },
                    message: 'must be number',
                  },
                ];
                return false;
              }
              var valid0 = _errs4 === errors;
            } else {
              var valid0 = true;
            }
            if (valid0) {
              if (data.tasks !== undefined) {
                let data2 = data.tasks;
                const _errs6 = errors;
                if (errors === _errs6) {
                  if (Array.isArray(data2)) {
                    var valid1 = true;
                    const len0 = data2.length;
                    for (let i0 = 0; i0 < len0; i0++) {
                      const _errs8 = errors;
                      if (
                        !validate31(data2[i0], {
                          instancePath: instancePath + '/tasks/' + i0,
                          parentData: data2,
                          parentDataProperty: i0,
                          rootData,
                          dynamicAnchors,
                        })
                      ) {
                        vErrors =
                          vErrors === null ? validate31.errors : vErrors.concat(validate31.errors);
                        errors = vErrors.length;
                      }
                      var valid1 = _errs8 === errors;
                      if (!valid1) {
                        break;
                      }
                    }
                  } else {
                    validate30.errors = [
                      {
                        instancePath: instancePath + '/tasks',
                        schemaPath: '#/properties/tasks/type',
                        keyword: 'type',
                        params: { type: 'array' },
                        message: 'must be array',
                      },
                    ];
                    return false;
                  }
                }
                var valid0 = _errs6 === errors;
              } else {
                var valid0 = true;
              }
              if (valid0) {
                if (data.commands !== undefined) {
                  let data4 = data.commands;
                  const _errs9 = errors;
                  if (errors === _errs9) {
                    if (Array.isArray(data4)) {
                      var valid2 = true;
                      const len1 = data4.length;
                      for (let i1 = 0; i1 < len1; i1++) {
                        let data5 = data4[i1];
                        const _errs11 = errors;
                        const _errs12 = errors;
                        if (errors === _errs12) {
                          if (data5 && typeof data5 == 'object' && !Array.isArray(data5)) {
                            let missing1;
                            if (
                              (data5.id === undefined && (missing1 = 'id')) ||
                              (data5.robot_id === undefined && (missing1 = 'robot_id')) ||
                              (data5.kind === undefined && (missing1 = 'kind')) ||
                              (data5.status === undefined && (missing1 = 'status')) ||
                              (data5.reason === undefined && (missing1 = 'reason')) ||
                              (data5.operator === undefined && (missing1 = 'operator')) ||
                              (data5.task_id === undefined && (missing1 = 'task_id')) ||
                              (data5.issued_at === undefined && (missing1 = 'issued_at')) ||
                              (data5.updated_at === undefined && (missing1 = 'updated_at'))
                            ) {
                              validate30.errors = [
                                {
                                  instancePath: instancePath + '/commands/' + i1,
                                  schemaPath: '#/$defs/command/required',
                                  keyword: 'required',
                                  params: { missingProperty: missing1 },
                                  message: "must have required property '" + missing1 + "'",
                                },
                              ];
                              return false;
                            } else {
                              const _errs14 = errors;
                              for (const key1 in data5) {
                                if (!func1.call(schema47.properties, key1)) {
                                  validate30.errors = [
                                    {
                                      instancePath: instancePath + '/commands/' + i1,
                                      schemaPath: '#/$defs/command/additionalProperties',
                                      keyword: 'additionalProperties',
                                      params: { additionalProperty: key1 },
                                      message: 'must NOT have additional properties',
                                    },
                                  ];
                                  return false;
                                  break;
                                }
                              }
                              if (_errs14 === errors) {
                                if (data5.id !== undefined) {
                                  let data6 = data5.id;
                                  const _errs15 = errors;
                                  if (errors === _errs15) {
                                    if (typeof data6 === 'string') {
                                      if (!pattern8.test(data6)) {
                                        validate30.errors = [
                                          {
                                            instancePath: instancePath + '/commands/' + i1 + '/id',
                                            schemaPath: '#/$defs/command/properties/id/pattern',
                                            keyword: 'pattern',
                                            params: { pattern: '^C-[0-9]{4,}$' },
                                            message: 'must match pattern "' + '^C-[0-9]{4,}$' + '"',
                                          },
                                        ];
                                        return false;
                                      }
                                    } else {
                                      validate30.errors = [
                                        {
                                          instancePath: instancePath + '/commands/' + i1 + '/id',
                                          schemaPath: '#/$defs/command/properties/id/type',
                                          keyword: 'type',
                                          params: { type: 'string' },
                                          message: 'must be string',
                                        },
                                      ];
                                      return false;
                                    }
                                  }
                                  var valid4 = _errs15 === errors;
                                } else {
                                  var valid4 = true;
                                }
                                if (valid4) {
                                  if (data5.robot_id !== undefined) {
                                    let data7 = data5.robot_id;
                                    const _errs17 = errors;
                                    if (errors === _errs17) {
                                      if (typeof data7 === 'string') {
                                        if (!pattern4.test(data7)) {
                                          validate30.errors = [
                                            {
                                              instancePath:
                                                instancePath + '/commands/' + i1 + '/robot_id',
                                              schemaPath:
                                                '#/$defs/command/properties/robot_id/pattern',
                                              keyword: 'pattern',
                                              params: { pattern: '^(AMR|HUM)-[0-9]{2,3}$' },
                                              message:
                                                'must match pattern "' +
                                                '^(AMR|HUM)-[0-9]{2,3}$' +
                                                '"',
                                            },
                                          ];
                                          return false;
                                        }
                                      } else {
                                        validate30.errors = [
                                          {
                                            instancePath:
                                              instancePath + '/commands/' + i1 + '/robot_id',
                                            schemaPath: '#/$defs/command/properties/robot_id/type',
                                            keyword: 'type',
                                            params: { type: 'string' },
                                            message: 'must be string',
                                          },
                                        ];
                                        return false;
                                      }
                                    }
                                    var valid4 = _errs17 === errors;
                                  } else {
                                    var valid4 = true;
                                  }
                                  if (valid4) {
                                    if (data5.kind !== undefined) {
                                      let data8 = data5.kind;
                                      const _errs19 = errors;
                                      if (!(
                                        data8 === 'ASSIGN_TASK' ||
                                        data8 === 'PAUSE' ||
                                        data8 === 'RESUME' ||
                                        data8 === 'RETURN_TO_DOCK' ||
                                        data8 === 'CANCEL_TASK' ||
                                        data8 === 'ESTOP' ||
                                        data8 === 'CLEAR_ESTOP'
                                      )) {
                                        validate30.errors = [
                                          {
                                            instancePath:
                                              instancePath + '/commands/' + i1 + '/kind',
                                            schemaPath: '#/$defs/command/properties/kind/enum',
                                            keyword: 'enum',
                                            params: {
                                              allowedValues: schema47.properties.kind.enum,
                                            },
                                            message: 'must be equal to one of the allowed values',
                                          },
                                        ];
                                        return false;
                                      }
                                      var valid4 = _errs19 === errors;
                                    } else {
                                      var valid4 = true;
                                    }
                                    if (valid4) {
                                      if (data5.status !== undefined) {
                                        let data9 = data5.status;
                                        const _errs20 = errors;
                                        if (!(
                                          data9 === 'issued' ||
                                          data9 === 'delivered' ||
                                          data9 === 'accepted' ||
                                          data9 === 'rejected' ||
                                          data9 === 'timed_out'
                                        )) {
                                          validate30.errors = [
                                            {
                                              instancePath:
                                                instancePath + '/commands/' + i1 + '/status',
                                              schemaPath: '#/$defs/command/properties/status/enum',
                                              keyword: 'enum',
                                              params: {
                                                allowedValues: schema47.properties.status.enum,
                                              },
                                              message: 'must be equal to one of the allowed values',
                                            },
                                          ];
                                          return false;
                                        }
                                        var valid4 = _errs20 === errors;
                                      } else {
                                        var valid4 = true;
                                      }
                                      if (valid4) {
                                        if (data5.reason !== undefined) {
                                          let data10 = data5.reason;
                                          const _errs21 = errors;
                                          if (typeof data10 !== 'string' && data10 !== null) {
                                            validate30.errors = [
                                              {
                                                instancePath:
                                                  instancePath + '/commands/' + i1 + '/reason',
                                                schemaPath:
                                                  '#/$defs/command/properties/reason/type',
                                                keyword: 'type',
                                                params: { type: schema47.properties.reason.type },
                                                message: 'must be string,null',
                                              },
                                            ];
                                            return false;
                                          }
                                          var valid4 = _errs21 === errors;
                                        } else {
                                          var valid4 = true;
                                        }
                                        if (valid4) {
                                          if (data5.operator !== undefined) {
                                            const _errs23 = errors;
                                            if (typeof data5.operator !== 'string') {
                                              validate30.errors = [
                                                {
                                                  instancePath:
                                                    instancePath + '/commands/' + i1 + '/operator',
                                                  schemaPath:
                                                    '#/$defs/command/properties/operator/type',
                                                  keyword: 'type',
                                                  params: { type: 'string' },
                                                  message: 'must be string',
                                                },
                                              ];
                                              return false;
                                            }
                                            var valid4 = _errs23 === errors;
                                          } else {
                                            var valid4 = true;
                                          }
                                          if (valid4) {
                                            if (data5.task_id !== undefined) {
                                              let data12 = data5.task_id;
                                              const _errs25 = errors;
                                              if (typeof data12 !== 'string' && data12 !== null) {
                                                validate30.errors = [
                                                  {
                                                    instancePath:
                                                      instancePath + '/commands/' + i1 + '/task_id',
                                                    schemaPath:
                                                      '#/$defs/command/properties/task_id/type',
                                                    keyword: 'type',
                                                    params: {
                                                      type: schema47.properties.task_id.type,
                                                    },
                                                    message: 'must be string,null',
                                                  },
                                                ];
                                                return false;
                                              }
                                              var valid4 = _errs25 === errors;
                                            } else {
                                              var valid4 = true;
                                            }
                                            if (valid4) {
                                              if (data5.issued_at !== undefined) {
                                                let data13 = data5.issued_at;
                                                const _errs27 = errors;
                                                if (!(
                                                  typeof data13 == 'number' &&
                                                  !(data13 % 1) &&
                                                  !isNaN(data13) &&
                                                  isFinite(data13)
                                                )) {
                                                  validate30.errors = [
                                                    {
                                                      instancePath:
                                                        instancePath +
                                                        '/commands/' +
                                                        i1 +
                                                        '/issued_at',
                                                      schemaPath:
                                                        '#/$defs/command/properties/issued_at/type',
                                                      keyword: 'type',
                                                      params: { type: 'integer' },
                                                      message: 'must be integer',
                                                    },
                                                  ];
                                                  return false;
                                                }
                                                var valid4 = _errs27 === errors;
                                              } else {
                                                var valid4 = true;
                                              }
                                              if (valid4) {
                                                if (data5.updated_at !== undefined) {
                                                  let data14 = data5.updated_at;
                                                  const _errs29 = errors;
                                                  if (!(
                                                    typeof data14 == 'number' &&
                                                    !(data14 % 1) &&
                                                    !isNaN(data14) &&
                                                    isFinite(data14)
                                                  )) {
                                                    validate30.errors = [
                                                      {
                                                        instancePath:
                                                          instancePath +
                                                          '/commands/' +
                                                          i1 +
                                                          '/updated_at',
                                                        schemaPath:
                                                          '#/$defs/command/properties/updated_at/type',
                                                        keyword: 'type',
                                                        params: { type: 'integer' },
                                                        message: 'must be integer',
                                                      },
                                                    ];
                                                    return false;
                                                  }
                                                  var valid4 = _errs29 === errors;
                                                } else {
                                                  var valid4 = true;
                                                }
                                              }
                                            }
                                          }
                                        }
                                      }
                                    }
                                  }
                                }
                              }
                            }
                          } else {
                            validate30.errors = [
                              {
                                instancePath: instancePath + '/commands/' + i1,
                                schemaPath: '#/$defs/command/type',
                                keyword: 'type',
                                params: { type: 'object' },
                                message: 'must be object',
                              },
                            ];
                            return false;
                          }
                        }
                        var valid2 = _errs11 === errors;
                        if (!valid2) {
                          break;
                        }
                      }
                    } else {
                      validate30.errors = [
                        {
                          instancePath: instancePath + '/commands',
                          schemaPath: '#/properties/commands/type',
                          keyword: 'type',
                          params: { type: 'array' },
                          message: 'must be array',
                        },
                      ];
                      return false;
                    }
                  }
                  var valid0 = _errs9 === errors;
                } else {
                  var valid0 = true;
                }
                if (valid0) {
                  if (data.chargers !== undefined) {
                    let data15 = data.chargers;
                    const _errs31 = errors;
                    if (errors === _errs31) {
                      if (Array.isArray(data15)) {
                        var valid5 = true;
                        const len2 = data15.length;
                        for (let i2 = 0; i2 < len2; i2++) {
                          let data16 = data15[i2];
                          const _errs33 = errors;
                          if (errors === _errs33) {
                            if (data16 && typeof data16 == 'object' && !Array.isArray(data16)) {
                              let missing2;
                              if (
                                (data16.id === undefined && (missing2 = 'id')) ||
                                (data16.robot_id === undefined && (missing2 = 'robot_id'))
                              ) {
                                validate30.errors = [
                                  {
                                    instancePath: instancePath + '/chargers/' + i2,
                                    schemaPath: '#/properties/chargers/items/required',
                                    keyword: 'required',
                                    params: { missingProperty: missing2 },
                                    message: "must have required property '" + missing2 + "'",
                                  },
                                ];
                                return false;
                              } else {
                                const _errs35 = errors;
                                for (const key2 in data16) {
                                  if (!(key2 === 'id' || key2 === 'robot_id')) {
                                    validate30.errors = [
                                      {
                                        instancePath: instancePath + '/chargers/' + i2,
                                        schemaPath:
                                          '#/properties/chargers/items/additionalProperties',
                                        keyword: 'additionalProperties',
                                        params: { additionalProperty: key2 },
                                        message: 'must NOT have additional properties',
                                      },
                                    ];
                                    return false;
                                    break;
                                  }
                                }
                                if (_errs35 === errors) {
                                  if (data16.id !== undefined) {
                                    const _errs36 = errors;
                                    if (typeof data16.id !== 'string') {
                                      validate30.errors = [
                                        {
                                          instancePath: instancePath + '/chargers/' + i2 + '/id',
                                          schemaPath:
                                            '#/properties/chargers/items/properties/id/type',
                                          keyword: 'type',
                                          params: { type: 'string' },
                                          message: 'must be string',
                                        },
                                      ];
                                      return false;
                                    }
                                    var valid6 = _errs36 === errors;
                                  } else {
                                    var valid6 = true;
                                  }
                                  if (valid6) {
                                    if (data16.robot_id !== undefined) {
                                      let data18 = data16.robot_id;
                                      const _errs38 = errors;
                                      if (typeof data18 !== 'string' && data18 !== null) {
                                        validate30.errors = [
                                          {
                                            instancePath:
                                              instancePath + '/chargers/' + i2 + '/robot_id',
                                            schemaPath:
                                              '#/properties/chargers/items/properties/robot_id/type',
                                            keyword: 'type',
                                            params: {
                                              type: schema43.properties.chargers.items.properties
                                                .robot_id.type,
                                            },
                                            message: 'must be string,null',
                                          },
                                        ];
                                        return false;
                                      }
                                      var valid6 = _errs38 === errors;
                                    } else {
                                      var valid6 = true;
                                    }
                                  }
                                }
                              }
                            } else {
                              validate30.errors = [
                                {
                                  instancePath: instancePath + '/chargers/' + i2,
                                  schemaPath: '#/properties/chargers/items/type',
                                  keyword: 'type',
                                  params: { type: 'object' },
                                  message: 'must be object',
                                },
                              ];
                              return false;
                            }
                          }
                          var valid5 = _errs33 === errors;
                          if (!valid5) {
                            break;
                          }
                        }
                      } else {
                        validate30.errors = [
                          {
                            instancePath: instancePath + '/chargers',
                            schemaPath: '#/properties/chargers/type',
                            keyword: 'type',
                            params: { type: 'array' },
                            message: 'must be array',
                          },
                        ];
                        return false;
                      }
                    }
                    var valid0 = _errs31 === errors;
                  } else {
                    var valid0 = true;
                  }
                  if (valid0) {
                    if (data.charge_queue !== undefined) {
                      let data19 = data.charge_queue;
                      const _errs40 = errors;
                      if (errors === _errs40) {
                        if (Array.isArray(data19)) {
                          var valid7 = true;
                          const len3 = data19.length;
                          for (let i3 = 0; i3 < len3; i3++) {
                            const _errs42 = errors;
                            if (typeof data19[i3] !== 'string') {
                              validate30.errors = [
                                {
                                  instancePath: instancePath + '/charge_queue/' + i3,
                                  schemaPath: '#/properties/charge_queue/items/type',
                                  keyword: 'type',
                                  params: { type: 'string' },
                                  message: 'must be string',
                                },
                              ];
                              return false;
                            }
                            var valid7 = _errs42 === errors;
                            if (!valid7) {
                              break;
                            }
                          }
                        } else {
                          validate30.errors = [
                            {
                              instancePath: instancePath + '/charge_queue',
                              schemaPath: '#/properties/charge_queue/type',
                              keyword: 'type',
                              params: { type: 'array' },
                              message: 'must be array',
                            },
                          ];
                          return false;
                        }
                      }
                      var valid0 = _errs40 === errors;
                    } else {
                      var valid0 = true;
                    }
                  }
                }
              }
            }
          }
        }
      }
    } else {
      validate30.errors = [
        {
          instancePath,
          schemaPath: '#/type',
          keyword: 'type',
          params: { type: 'object' },
          message: 'must be object',
        },
      ];
      return false;
    }
  }
  validate30.errors = vErrors;
  return errors === 0;
}
validate30.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate21(
  data,
  { instancePath = '', parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate21.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (errors === 0) {
    if (data && typeof data == 'object' && !Array.isArray(data)) {
      let missing0;
      if (
        (data.type === undefined && (missing0 = 'type')) ||
        (data.site_id === undefined && (missing0 = 'site_id')) ||
        (data.server_time === undefined && (missing0 = 'server_time')) ||
        (data.robots === undefined && (missing0 = 'robots')) ||
        (data.demo === undefined && (missing0 = 'demo')) ||
        (data.public === undefined && (missing0 = 'public')) ||
        (data.limits === undefined && (missing0 = 'limits')) ||
        (data.alarms === undefined && (missing0 = 'alarms')) ||
        (data.incidents === undefined && (missing0 = 'incidents')) ||
        (data.dispatch === undefined && (missing0 = 'dispatch'))
      ) {
        validate21.errors = [
          {
            instancePath,
            schemaPath: '#/required',
            keyword: 'required',
            params: { missingProperty: missing0 },
            message: "must have required property '" + missing0 + "'",
          },
        ];
        return false;
      } else {
        const _errs1 = errors;
        for (const key0 in data) {
          if (!func1.call(schema32.properties, key0)) {
            validate21.errors = [
              {
                instancePath,
                schemaPath: '#/additionalProperties',
                keyword: 'additionalProperties',
                params: { additionalProperty: key0 },
                message: 'must NOT have additional properties',
              },
            ];
            return false;
            break;
          }
        }
        if (_errs1 === errors) {
          if (data.type !== undefined) {
            const _errs2 = errors;
            if ('snapshot' !== data.type) {
              validate21.errors = [
                {
                  instancePath: instancePath + '/type',
                  schemaPath: '#/properties/type/const',
                  keyword: 'const',
                  params: { allowedValue: 'snapshot' },
                  message: 'must be equal to constant',
                },
              ];
              return false;
            }
            var valid0 = _errs2 === errors;
          } else {
            var valid0 = true;
          }
          if (valid0) {
            if (data.site_id !== undefined) {
              const _errs3 = errors;
              if (typeof data.site_id !== 'string') {
                validate21.errors = [
                  {
                    instancePath: instancePath + '/site_id',
                    schemaPath: '#/properties/site_id/type',
                    keyword: 'type',
                    params: { type: 'string' },
                    message: 'must be string',
                  },
                ];
                return false;
              }
              var valid0 = _errs3 === errors;
            } else {
              var valid0 = true;
            }
            if (valid0) {
              if (data.server_time !== undefined) {
                let data2 = data.server_time;
                const _errs5 = errors;
                if (!(
                  typeof data2 == 'number' &&
                  !(data2 % 1) &&
                  !isNaN(data2) &&
                  isFinite(data2)
                )) {
                  validate21.errors = [
                    {
                      instancePath: instancePath + '/server_time',
                      schemaPath: '#/properties/server_time/type',
                      keyword: 'type',
                      params: { type: 'integer' },
                      message: 'must be integer',
                    },
                  ];
                  return false;
                }
                var valid0 = _errs5 === errors;
              } else {
                var valid0 = true;
              }
              if (valid0) {
                if (data.robots !== undefined) {
                  let data3 = data.robots;
                  const _errs7 = errors;
                  if (errors === _errs7) {
                    if (Array.isArray(data3)) {
                      var valid1 = true;
                      const len0 = data3.length;
                      for (let i0 = 0; i0 < len0; i0++) {
                        const _errs9 = errors;
                        if (
                          !validate22(data3[i0], {
                            instancePath: instancePath + '/robots/' + i0,
                            parentData: data3,
                            parentDataProperty: i0,
                            rootData,
                            dynamicAnchors,
                          })
                        ) {
                          vErrors =
                            vErrors === null
                              ? validate22.errors
                              : vErrors.concat(validate22.errors);
                          errors = vErrors.length;
                        }
                        var valid1 = _errs9 === errors;
                        if (!valid1) {
                          break;
                        }
                      }
                    } else {
                      validate21.errors = [
                        {
                          instancePath: instancePath + '/robots',
                          schemaPath: '#/properties/robots/type',
                          keyword: 'type',
                          params: { type: 'array' },
                          message: 'must be array',
                        },
                      ];
                      return false;
                    }
                  }
                  var valid0 = _errs7 === errors;
                } else {
                  var valid0 = true;
                }
                if (valid0) {
                  if (data.demo !== undefined) {
                    const _errs10 = errors;
                    if (typeof data.demo !== 'boolean') {
                      validate21.errors = [
                        {
                          instancePath: instancePath + '/demo',
                          schemaPath: '#/properties/demo/type',
                          keyword: 'type',
                          params: { type: 'boolean' },
                          message: 'must be boolean',
                        },
                      ];
                      return false;
                    }
                    var valid0 = _errs10 === errors;
                  } else {
                    var valid0 = true;
                  }
                  if (valid0) {
                    if (data.public !== undefined) {
                      let data6 = data.public;
                      const _errs12 = errors;
                      const _errs13 = errors;
                      let valid2 = false;
                      let passing0 = null;
                      const _errs14 = errors;
                      if (data6 !== null) {
                        const err0 = {
                          instancePath: instancePath + '/public',
                          schemaPath: '#/properties/public/oneOf/0/type',
                          keyword: 'type',
                          params: { type: 'null' },
                          message: 'must be null',
                        };
                        if (vErrors === null) {
                          vErrors = [err0];
                        } else {
                          vErrors.push(err0);
                        }
                        errors++;
                      }
                      var _valid0 = _errs14 === errors;
                      if (_valid0) {
                        valid2 = true;
                        passing0 = 0;
                      }
                      const _errs16 = errors;
                      if (errors === _errs16) {
                        if (data6 && typeof data6 == 'object' && !Array.isArray(data6)) {
                          let missing1;
                          if (data6.reset_every_s === undefined && (missing1 = 'reset_every_s')) {
                            const err1 = {
                              instancePath: instancePath + '/public',
                              schemaPath: '#/properties/public/oneOf/1/required',
                              keyword: 'required',
                              params: { missingProperty: missing1 },
                              message: "must have required property '" + missing1 + "'",
                            };
                            if (vErrors === null) {
                              vErrors = [err1];
                            } else {
                              vErrors.push(err1);
                            }
                            errors++;
                          } else {
                            const _errs18 = errors;
                            for (const key1 in data6) {
                              if (!(key1 === 'reset_every_s')) {
                                const err2 = {
                                  instancePath: instancePath + '/public',
                                  schemaPath: '#/properties/public/oneOf/1/additionalProperties',
                                  keyword: 'additionalProperties',
                                  params: { additionalProperty: key1 },
                                  message: 'must NOT have additional properties',
                                };
                                if (vErrors === null) {
                                  vErrors = [err2];
                                } else {
                                  vErrors.push(err2);
                                }
                                errors++;
                                break;
                              }
                            }
                            if (_errs18 === errors) {
                              if (data6.reset_every_s !== undefined) {
                                let data7 = data6.reset_every_s;
                                const _errs19 = errors;
                                if (!(
                                  typeof data7 == 'number' &&
                                  !(data7 % 1) &&
                                  !isNaN(data7) &&
                                  isFinite(data7)
                                )) {
                                  const err3 = {
                                    instancePath: instancePath + '/public/reset_every_s',
                                    schemaPath:
                                      '#/properties/public/oneOf/1/properties/reset_every_s/type',
                                    keyword: 'type',
                                    params: { type: 'integer' },
                                    message: 'must be integer',
                                  };
                                  if (vErrors === null) {
                                    vErrors = [err3];
                                  } else {
                                    vErrors.push(err3);
                                  }
                                  errors++;
                                }
                                if (errors === _errs19) {
                                  if (typeof data7 == 'number' && isFinite(data7)) {
                                    if (data7 < 60 || isNaN(data7)) {
                                      const err4 = {
                                        instancePath: instancePath + '/public/reset_every_s',
                                        schemaPath:
                                          '#/properties/public/oneOf/1/properties/reset_every_s/minimum',
                                        keyword: 'minimum',
                                        params: { comparison: '>=', limit: 60 },
                                        message: 'must be >= 60',
                                      };
                                      if (vErrors === null) {
                                        vErrors = [err4];
                                      } else {
                                        vErrors.push(err4);
                                      }
                                      errors++;
                                    }
                                  }
                                }
                              }
                            }
                          }
                        } else {
                          const err5 = {
                            instancePath: instancePath + '/public',
                            schemaPath: '#/properties/public/oneOf/1/type',
                            keyword: 'type',
                            params: { type: 'object' },
                            message: 'must be object',
                          };
                          if (vErrors === null) {
                            vErrors = [err5];
                          } else {
                            vErrors.push(err5);
                          }
                          errors++;
                        }
                      }
                      var _valid0 = _errs16 === errors;
                      if (_valid0 && valid2) {
                        valid2 = false;
                        passing0 = [passing0, 1];
                      } else {
                        if (_valid0) {
                          valid2 = true;
                          passing0 = 1;
                        }
                      }
                      if (!valid2) {
                        const err6 = {
                          instancePath: instancePath + '/public',
                          schemaPath: '#/properties/public/oneOf',
                          keyword: 'oneOf',
                          params: { passingSchemas: passing0 },
                          message: 'must match exactly one schema in oneOf',
                        };
                        if (vErrors === null) {
                          vErrors = [err6];
                        } else {
                          vErrors.push(err6);
                        }
                        errors++;
                        validate21.errors = vErrors;
                        return false;
                      } else {
                        errors = _errs13;
                        if (vErrors !== null) {
                          if (_errs13) {
                            vErrors.length = _errs13;
                          } else {
                            vErrors = null;
                          }
                        }
                      }
                      var valid0 = _errs12 === errors;
                    } else {
                      var valid0 = true;
                    }
                    if (valid0) {
                      if (data.limits !== undefined) {
                        let data8 = data.limits;
                        const _errs21 = errors;
                        if (errors === _errs21) {
                          if (Array.isArray(data8)) {
                            var valid4 = true;
                            const len1 = data8.length;
                            for (let i1 = 0; i1 < len1; i1++) {
                              const _errs23 = errors;
                              if (
                                !validate24(data8[i1], {
                                  instancePath: instancePath + '/limits/' + i1,
                                  parentData: data8,
                                  parentDataProperty: i1,
                                  rootData,
                                  dynamicAnchors,
                                })
                              ) {
                                vErrors =
                                  vErrors === null
                                    ? validate24.errors
                                    : vErrors.concat(validate24.errors);
                                errors = vErrors.length;
                              }
                              var valid4 = _errs23 === errors;
                              if (!valid4) {
                                break;
                              }
                            }
                          } else {
                            validate21.errors = [
                              {
                                instancePath: instancePath + '/limits',
                                schemaPath: '#/properties/limits/type',
                                keyword: 'type',
                                params: { type: 'array' },
                                message: 'must be array',
                              },
                            ];
                            return false;
                          }
                        }
                        var valid0 = _errs21 === errors;
                      } else {
                        var valid0 = true;
                      }
                      if (valid0) {
                        if (data.alarms !== undefined) {
                          let data10 = data.alarms;
                          const _errs24 = errors;
                          if (errors === _errs24) {
                            if (Array.isArray(data10)) {
                              var valid5 = true;
                              const len2 = data10.length;
                              for (let i2 = 0; i2 < len2; i2++) {
                                const _errs26 = errors;
                                if (
                                  !validate26(data10[i2], {
                                    instancePath: instancePath + '/alarms/' + i2,
                                    parentData: data10,
                                    parentDataProperty: i2,
                                    rootData,
                                    dynamicAnchors,
                                  })
                                ) {
                                  vErrors =
                                    vErrors === null
                                      ? validate26.errors
                                      : vErrors.concat(validate26.errors);
                                  errors = vErrors.length;
                                }
                                var valid5 = _errs26 === errors;
                                if (!valid5) {
                                  break;
                                }
                              }
                            } else {
                              validate21.errors = [
                                {
                                  instancePath: instancePath + '/alarms',
                                  schemaPath: '#/properties/alarms/type',
                                  keyword: 'type',
                                  params: { type: 'array' },
                                  message: 'must be array',
                                },
                              ];
                              return false;
                            }
                          }
                          var valid0 = _errs24 === errors;
                        } else {
                          var valid0 = true;
                        }
                        if (valid0) {
                          if (data.incidents !== undefined) {
                            let data12 = data.incidents;
                            const _errs27 = errors;
                            if (errors === _errs27) {
                              if (Array.isArray(data12)) {
                                var valid6 = true;
                                const len3 = data12.length;
                                for (let i3 = 0; i3 < len3; i3++) {
                                  const _errs29 = errors;
                                  if (
                                    !validate28(data12[i3], {
                                      instancePath: instancePath + '/incidents/' + i3,
                                      parentData: data12,
                                      parentDataProperty: i3,
                                      rootData,
                                      dynamicAnchors,
                                    })
                                  ) {
                                    vErrors =
                                      vErrors === null
                                        ? validate28.errors
                                        : vErrors.concat(validate28.errors);
                                    errors = vErrors.length;
                                  }
                                  var valid6 = _errs29 === errors;
                                  if (!valid6) {
                                    break;
                                  }
                                }
                              } else {
                                validate21.errors = [
                                  {
                                    instancePath: instancePath + '/incidents',
                                    schemaPath: '#/properties/incidents/type',
                                    keyword: 'type',
                                    params: { type: 'array' },
                                    message: 'must be array',
                                  },
                                ];
                                return false;
                              }
                            }
                            var valid0 = _errs27 === errors;
                          } else {
                            var valid0 = true;
                          }
                          if (valid0) {
                            if (data.dispatch !== undefined) {
                              const _errs30 = errors;
                              if (
                                !validate30(data.dispatch, {
                                  instancePath: instancePath + '/dispatch',
                                  parentData: data,
                                  parentDataProperty: 'dispatch',
                                  rootData,
                                  dynamicAnchors,
                                })
                              ) {
                                vErrors =
                                  vErrors === null
                                    ? validate30.errors
                                    : vErrors.concat(validate30.errors);
                                errors = vErrors.length;
                              }
                              var valid0 = _errs30 === errors;
                            } else {
                              var valid0 = true;
                            }
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    } else {
      validate21.errors = [
        {
          instancePath,
          schemaPath: '#/type',
          keyword: 'type',
          params: { type: 'object' },
          message: 'must be object',
        },
      ];
      return false;
    }
  }
  validate21.errors = vErrors;
  return errors === 0;
}
validate21.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
const schema48 = {
  title: 'RobotsMessage',
  type: 'object',
  additionalProperties: false,
  required: ['type', 'server_time', 'robots'],
  properties: {
    type: { const: 'robots' },
    server_time: { type: 'integer' },
    robots: { type: 'array', items: { $ref: '#/$defs/robot' } },
  },
};
function validate35(
  data,
  { instancePath = '', parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate35.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (errors === 0) {
    if (data && typeof data == 'object' && !Array.isArray(data)) {
      let missing0;
      if (
        (data.type === undefined && (missing0 = 'type')) ||
        (data.server_time === undefined && (missing0 = 'server_time')) ||
        (data.robots === undefined && (missing0 = 'robots'))
      ) {
        validate35.errors = [
          {
            instancePath,
            schemaPath: '#/required',
            keyword: 'required',
            params: { missingProperty: missing0 },
            message: "must have required property '" + missing0 + "'",
          },
        ];
        return false;
      } else {
        const _errs1 = errors;
        for (const key0 in data) {
          if (!(key0 === 'type' || key0 === 'server_time' || key0 === 'robots')) {
            validate35.errors = [
              {
                instancePath,
                schemaPath: '#/additionalProperties',
                keyword: 'additionalProperties',
                params: { additionalProperty: key0 },
                message: 'must NOT have additional properties',
              },
            ];
            return false;
            break;
          }
        }
        if (_errs1 === errors) {
          if (data.type !== undefined) {
            const _errs2 = errors;
            if ('robots' !== data.type) {
              validate35.errors = [
                {
                  instancePath: instancePath + '/type',
                  schemaPath: '#/properties/type/const',
                  keyword: 'const',
                  params: { allowedValue: 'robots' },
                  message: 'must be equal to constant',
                },
              ];
              return false;
            }
            var valid0 = _errs2 === errors;
          } else {
            var valid0 = true;
          }
          if (valid0) {
            if (data.server_time !== undefined) {
              let data1 = data.server_time;
              const _errs3 = errors;
              if (!(typeof data1 == 'number' && !(data1 % 1) && !isNaN(data1) && isFinite(data1))) {
                validate35.errors = [
                  {
                    instancePath: instancePath + '/server_time',
                    schemaPath: '#/properties/server_time/type',
                    keyword: 'type',
                    params: { type: 'integer' },
                    message: 'must be integer',
                  },
                ];
                return false;
              }
              var valid0 = _errs3 === errors;
            } else {
              var valid0 = true;
            }
            if (valid0) {
              if (data.robots !== undefined) {
                let data2 = data.robots;
                const _errs5 = errors;
                if (errors === _errs5) {
                  if (Array.isArray(data2)) {
                    var valid1 = true;
                    const len0 = data2.length;
                    for (let i0 = 0; i0 < len0; i0++) {
                      const _errs7 = errors;
                      if (
                        !validate22(data2[i0], {
                          instancePath: instancePath + '/robots/' + i0,
                          parentData: data2,
                          parentDataProperty: i0,
                          rootData,
                          dynamicAnchors,
                        })
                      ) {
                        vErrors =
                          vErrors === null ? validate22.errors : vErrors.concat(validate22.errors);
                        errors = vErrors.length;
                      }
                      var valid1 = _errs7 === errors;
                      if (!valid1) {
                        break;
                      }
                    }
                  } else {
                    validate35.errors = [
                      {
                        instancePath: instancePath + '/robots',
                        schemaPath: '#/properties/robots/type',
                        keyword: 'type',
                        params: { type: 'array' },
                        message: 'must be array',
                      },
                    ];
                    return false;
                  }
                }
                var valid0 = _errs5 === errors;
              } else {
                var valid0 = true;
              }
            }
          }
        }
      }
    } else {
      validate35.errors = [
        {
          instancePath,
          schemaPath: '#/type',
          keyword: 'type',
          params: { type: 'object' },
          message: 'must be object',
        },
      ];
      return false;
    }
  }
  validate35.errors = vErrors;
  return errors === 0;
}
validate35.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
const schema49 = {
  title: 'AlarmsMessage',
  type: 'object',
  additionalProperties: false,
  required: ['type', 'server_time', 'alarms', 'incidents'],
  properties: {
    type: { const: 'alarms' },
    server_time: { type: 'integer' },
    alarms: {
      type: 'array',
      items: { $ref: '#/$defs/alarm' },
      description: 'The whole alarm board (it is small)',
    },
    incidents: { type: 'array', items: { $ref: '#/$defs/incident' } },
  },
};
function validate38(
  data,
  { instancePath = '', parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate38.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (errors === 0) {
    if (data && typeof data == 'object' && !Array.isArray(data)) {
      let missing0;
      if (
        (data.type === undefined && (missing0 = 'type')) ||
        (data.server_time === undefined && (missing0 = 'server_time')) ||
        (data.alarms === undefined && (missing0 = 'alarms')) ||
        (data.incidents === undefined && (missing0 = 'incidents'))
      ) {
        validate38.errors = [
          {
            instancePath,
            schemaPath: '#/required',
            keyword: 'required',
            params: { missingProperty: missing0 },
            message: "must have required property '" + missing0 + "'",
          },
        ];
        return false;
      } else {
        const _errs1 = errors;
        for (const key0 in data) {
          if (!(
            key0 === 'type' ||
            key0 === 'server_time' ||
            key0 === 'alarms' ||
            key0 === 'incidents'
          )) {
            validate38.errors = [
              {
                instancePath,
                schemaPath: '#/additionalProperties',
                keyword: 'additionalProperties',
                params: { additionalProperty: key0 },
                message: 'must NOT have additional properties',
              },
            ];
            return false;
            break;
          }
        }
        if (_errs1 === errors) {
          if (data.type !== undefined) {
            const _errs2 = errors;
            if ('alarms' !== data.type) {
              validate38.errors = [
                {
                  instancePath: instancePath + '/type',
                  schemaPath: '#/properties/type/const',
                  keyword: 'const',
                  params: { allowedValue: 'alarms' },
                  message: 'must be equal to constant',
                },
              ];
              return false;
            }
            var valid0 = _errs2 === errors;
          } else {
            var valid0 = true;
          }
          if (valid0) {
            if (data.server_time !== undefined) {
              let data1 = data.server_time;
              const _errs3 = errors;
              if (!(typeof data1 == 'number' && !(data1 % 1) && !isNaN(data1) && isFinite(data1))) {
                validate38.errors = [
                  {
                    instancePath: instancePath + '/server_time',
                    schemaPath: '#/properties/server_time/type',
                    keyword: 'type',
                    params: { type: 'integer' },
                    message: 'must be integer',
                  },
                ];
                return false;
              }
              var valid0 = _errs3 === errors;
            } else {
              var valid0 = true;
            }
            if (valid0) {
              if (data.alarms !== undefined) {
                let data2 = data.alarms;
                const _errs5 = errors;
                if (errors === _errs5) {
                  if (Array.isArray(data2)) {
                    var valid1 = true;
                    const len0 = data2.length;
                    for (let i0 = 0; i0 < len0; i0++) {
                      const _errs7 = errors;
                      if (
                        !validate26(data2[i0], {
                          instancePath: instancePath + '/alarms/' + i0,
                          parentData: data2,
                          parentDataProperty: i0,
                          rootData,
                          dynamicAnchors,
                        })
                      ) {
                        vErrors =
                          vErrors === null ? validate26.errors : vErrors.concat(validate26.errors);
                        errors = vErrors.length;
                      }
                      var valid1 = _errs7 === errors;
                      if (!valid1) {
                        break;
                      }
                    }
                  } else {
                    validate38.errors = [
                      {
                        instancePath: instancePath + '/alarms',
                        schemaPath: '#/properties/alarms/type',
                        keyword: 'type',
                        params: { type: 'array' },
                        message: 'must be array',
                      },
                    ];
                    return false;
                  }
                }
                var valid0 = _errs5 === errors;
              } else {
                var valid0 = true;
              }
              if (valid0) {
                if (data.incidents !== undefined) {
                  let data4 = data.incidents;
                  const _errs8 = errors;
                  if (errors === _errs8) {
                    if (Array.isArray(data4)) {
                      var valid2 = true;
                      const len1 = data4.length;
                      for (let i1 = 0; i1 < len1; i1++) {
                        const _errs10 = errors;
                        if (
                          !validate28(data4[i1], {
                            instancePath: instancePath + '/incidents/' + i1,
                            parentData: data4,
                            parentDataProperty: i1,
                            rootData,
                            dynamicAnchors,
                          })
                        ) {
                          vErrors =
                            vErrors === null
                              ? validate28.errors
                              : vErrors.concat(validate28.errors);
                          errors = vErrors.length;
                        }
                        var valid2 = _errs10 === errors;
                        if (!valid2) {
                          break;
                        }
                      }
                    } else {
                      validate38.errors = [
                        {
                          instancePath: instancePath + '/incidents',
                          schemaPath: '#/properties/incidents/type',
                          keyword: 'type',
                          params: { type: 'array' },
                          message: 'must be array',
                        },
                      ];
                      return false;
                    }
                  }
                  var valid0 = _errs8 === errors;
                } else {
                  var valid0 = true;
                }
              }
            }
          }
        }
      }
    } else {
      validate38.errors = [
        {
          instancePath,
          schemaPath: '#/type',
          keyword: 'type',
          params: { type: 'object' },
          message: 'must be object',
        },
      ];
      return false;
    }
  }
  validate38.errors = vErrors;
  return errors === 0;
}
validate38.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
const schema50 = {
  type: 'object',
  additionalProperties: false,
  required: ['type', 'server_time', 'dispatch'],
  properties: {
    type: { const: 'dispatch' },
    server_time: { type: 'integer' },
    dispatch: { $ref: '#/$defs/dispatchState' },
  },
  title: 'DispatchMessage',
};
function validate42(
  data,
  { instancePath = '', parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate42.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (errors === 0) {
    if (data && typeof data == 'object' && !Array.isArray(data)) {
      let missing0;
      if (
        (data.type === undefined && (missing0 = 'type')) ||
        (data.server_time === undefined && (missing0 = 'server_time')) ||
        (data.dispatch === undefined && (missing0 = 'dispatch'))
      ) {
        validate42.errors = [
          {
            instancePath,
            schemaPath: '#/required',
            keyword: 'required',
            params: { missingProperty: missing0 },
            message: "must have required property '" + missing0 + "'",
          },
        ];
        return false;
      } else {
        const _errs1 = errors;
        for (const key0 in data) {
          if (!(key0 === 'type' || key0 === 'server_time' || key0 === 'dispatch')) {
            validate42.errors = [
              {
                instancePath,
                schemaPath: '#/additionalProperties',
                keyword: 'additionalProperties',
                params: { additionalProperty: key0 },
                message: 'must NOT have additional properties',
              },
            ];
            return false;
            break;
          }
        }
        if (_errs1 === errors) {
          if (data.type !== undefined) {
            const _errs2 = errors;
            if ('dispatch' !== data.type) {
              validate42.errors = [
                {
                  instancePath: instancePath + '/type',
                  schemaPath: '#/properties/type/const',
                  keyword: 'const',
                  params: { allowedValue: 'dispatch' },
                  message: 'must be equal to constant',
                },
              ];
              return false;
            }
            var valid0 = _errs2 === errors;
          } else {
            var valid0 = true;
          }
          if (valid0) {
            if (data.server_time !== undefined) {
              let data1 = data.server_time;
              const _errs3 = errors;
              if (!(typeof data1 == 'number' && !(data1 % 1) && !isNaN(data1) && isFinite(data1))) {
                validate42.errors = [
                  {
                    instancePath: instancePath + '/server_time',
                    schemaPath: '#/properties/server_time/type',
                    keyword: 'type',
                    params: { type: 'integer' },
                    message: 'must be integer',
                  },
                ];
                return false;
              }
              var valid0 = _errs3 === errors;
            } else {
              var valid0 = true;
            }
            if (valid0) {
              if (data.dispatch !== undefined) {
                const _errs5 = errors;
                if (
                  !validate30(data.dispatch, {
                    instancePath: instancePath + '/dispatch',
                    parentData: data,
                    parentDataProperty: 'dispatch',
                    rootData,
                    dynamicAnchors,
                  })
                ) {
                  vErrors =
                    vErrors === null ? validate30.errors : vErrors.concat(validate30.errors);
                  errors = vErrors.length;
                }
                var valid0 = _errs5 === errors;
              } else {
                var valid0 = true;
              }
            }
          }
        }
      }
    } else {
      validate42.errors = [
        {
          instancePath,
          schemaPath: '#/type',
          keyword: 'type',
          params: { type: 'object' },
          message: 'must be object',
        },
      ];
      return false;
    }
  }
  validate42.errors = vErrors;
  return errors === 0;
}
validate42.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate20(
  data,
  { instancePath = '', parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="https://rfcc.local/schemas/ws.schema.json" */ let vErrors = null;
  let errors = 0;
  const evaluated0 = validate20.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  const _errs0 = errors;
  let valid0 = false;
  let passing0 = null;
  const _errs1 = errors;
  if (
    !validate21(data, { instancePath, parentData, parentDataProperty, rootData, dynamicAnchors })
  ) {
    vErrors = vErrors === null ? validate21.errors : vErrors.concat(validate21.errors);
    errors = vErrors.length;
  }
  var _valid0 = _errs1 === errors;
  if (_valid0) {
    valid0 = true;
    passing0 = 0;
    var props0 = true;
  }
  const _errs2 = errors;
  if (
    !validate35(data, { instancePath, parentData, parentDataProperty, rootData, dynamicAnchors })
  ) {
    vErrors = vErrors === null ? validate35.errors : vErrors.concat(validate35.errors);
    errors = vErrors.length;
  }
  var _valid0 = _errs2 === errors;
  if (_valid0 && valid0) {
    valid0 = false;
    passing0 = [passing0, 1];
  } else {
    if (_valid0) {
      valid0 = true;
      passing0 = 1;
      if (props0 !== true) {
        props0 = true;
      }
    }
    const _errs3 = errors;
    if (
      !validate38(data, { instancePath, parentData, parentDataProperty, rootData, dynamicAnchors })
    ) {
      vErrors = vErrors === null ? validate38.errors : vErrors.concat(validate38.errors);
      errors = vErrors.length;
    }
    var _valid0 = _errs3 === errors;
    if (_valid0 && valid0) {
      valid0 = false;
      passing0 = [passing0, 2];
    } else {
      if (_valid0) {
        valid0 = true;
        passing0 = 2;
        if (props0 !== true) {
          props0 = true;
        }
      }
      const _errs4 = errors;
      if (
        !validate42(data, {
          instancePath,
          parentData,
          parentDataProperty,
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate42.errors : vErrors.concat(validate42.errors);
        errors = vErrors.length;
      }
      var _valid0 = _errs4 === errors;
      if (_valid0 && valid0) {
        valid0 = false;
        passing0 = [passing0, 3];
      } else {
        if (_valid0) {
          valid0 = true;
          passing0 = 3;
          if (props0 !== true) {
            props0 = true;
          }
        }
      }
    }
  }
  if (!valid0) {
    const err0 = {
      instancePath,
      schemaPath: '#/oneOf',
      keyword: 'oneOf',
      params: { passingSchemas: passing0 },
      message: 'must match exactly one schema in oneOf',
    };
    if (vErrors === null) {
      vErrors = [err0];
    } else {
      vErrors.push(err0);
    }
    errors++;
    validate20.errors = vErrors;
    return false;
  } else {
    errors = _errs0;
    if (vErrors !== null) {
      if (_errs0) {
        vErrors.length = _errs0;
      } else {
        vErrors = null;
      }
    }
  }
  validate20.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate20.evaluated = { dynamicProps: true, dynamicItems: false };
export const isRobotHistory = validate45;
const schema51 = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: 'https://rfcc.local/schemas/history.schema.json',
  title: 'RobotHistory',
  description:
    'GET /api/robots/{id}/history?minutes=N (15-1440). Each charted channel bucketed over time: series[ch].avg[i], .min[i] and .max[i] belong to the bucket starting at t[i]. Buckets with no data are left out, so a gap in t is a gap in the data. Windows under ~2 h read raw rows; longer ones read the 1-minute aggregate.',
  type: 'object',
  additionalProperties: false,
  required: ['robot_id', 'from', 'to', 'bucket_ms', 'source', 't', 'series'],
  properties: {
    robot_id: { type: 'string' },
    from: { type: 'integer' },
    to: { type: 'integer' },
    bucket_ms: { type: 'integer', minimum: 1000 },
    source: { enum: ['raw', '1m'] },
    t: { type: 'array', items: { type: 'integer' } },
    series: {
      type: 'object',
      additionalProperties: false,
      required: ['battery.soc', 'battery.temp', 'motor_temp_max', 'wifi_rssi', 'loc_confidence'],
      properties: {
        'battery.soc': { $ref: '#/$defs/series' },
        'battery.temp': { $ref: '#/$defs/series' },
        motor_temp_max: { $ref: '#/$defs/series' },
        wifi_rssi: { $ref: '#/$defs/series' },
        loc_confidence: { $ref: '#/$defs/series' },
      },
    },
  },
  $defs: {
    series: {
      title: 'Series',
      type: 'object',
      additionalProperties: false,
      required: ['avg', 'min', 'max'],
      properties: {
        avg: { type: 'array', items: { type: 'number' } },
        min: { type: 'array', items: { type: 'number' } },
        max: { type: 'array', items: { type: 'number' } },
      },
    },
  },
};
const schema52 = {
  title: 'Series',
  type: 'object',
  additionalProperties: false,
  required: ['avg', 'min', 'max'],
  properties: {
    avg: { type: 'array', items: { type: 'number' } },
    min: { type: 'array', items: { type: 'number' } },
    max: { type: 'array', items: { type: 'number' } },
  },
};
function validate45(
  data,
  { instancePath = '', parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="https://rfcc.local/schemas/history.schema.json" */ let vErrors = null;
  let errors = 0;
  const evaluated0 = validate45.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (errors === 0) {
    if (data && typeof data == 'object' && !Array.isArray(data)) {
      let missing0;
      if (
        (data.robot_id === undefined && (missing0 = 'robot_id')) ||
        (data.from === undefined && (missing0 = 'from')) ||
        (data.to === undefined && (missing0 = 'to')) ||
        (data.bucket_ms === undefined && (missing0 = 'bucket_ms')) ||
        (data.source === undefined && (missing0 = 'source')) ||
        (data.t === undefined && (missing0 = 't')) ||
        (data.series === undefined && (missing0 = 'series'))
      ) {
        validate45.errors = [
          {
            instancePath,
            schemaPath: '#/required',
            keyword: 'required',
            params: { missingProperty: missing0 },
            message: "must have required property '" + missing0 + "'",
          },
        ];
        return false;
      } else {
        const _errs1 = errors;
        for (const key0 in data) {
          if (!(
            key0 === 'robot_id' ||
            key0 === 'from' ||
            key0 === 'to' ||
            key0 === 'bucket_ms' ||
            key0 === 'source' ||
            key0 === 't' ||
            key0 === 'series'
          )) {
            validate45.errors = [
              {
                instancePath,
                schemaPath: '#/additionalProperties',
                keyword: 'additionalProperties',
                params: { additionalProperty: key0 },
                message: 'must NOT have additional properties',
              },
            ];
            return false;
            break;
          }
        }
        if (_errs1 === errors) {
          if (data.robot_id !== undefined) {
            const _errs2 = errors;
            if (typeof data.robot_id !== 'string') {
              validate45.errors = [
                {
                  instancePath: instancePath + '/robot_id',
                  schemaPath: '#/properties/robot_id/type',
                  keyword: 'type',
                  params: { type: 'string' },
                  message: 'must be string',
                },
              ];
              return false;
            }
            var valid0 = _errs2 === errors;
          } else {
            var valid0 = true;
          }
          if (valid0) {
            if (data.from !== undefined) {
              let data1 = data.from;
              const _errs4 = errors;
              if (!(typeof data1 == 'number' && !(data1 % 1) && !isNaN(data1) && isFinite(data1))) {
                validate45.errors = [
                  {
                    instancePath: instancePath + '/from',
                    schemaPath: '#/properties/from/type',
                    keyword: 'type',
                    params: { type: 'integer' },
                    message: 'must be integer',
                  },
                ];
                return false;
              }
              var valid0 = _errs4 === errors;
            } else {
              var valid0 = true;
            }
            if (valid0) {
              if (data.to !== undefined) {
                let data2 = data.to;
                const _errs6 = errors;
                if (!(
                  typeof data2 == 'number' &&
                  !(data2 % 1) &&
                  !isNaN(data2) &&
                  isFinite(data2)
                )) {
                  validate45.errors = [
                    {
                      instancePath: instancePath + '/to',
                      schemaPath: '#/properties/to/type',
                      keyword: 'type',
                      params: { type: 'integer' },
                      message: 'must be integer',
                    },
                  ];
                  return false;
                }
                var valid0 = _errs6 === errors;
              } else {
                var valid0 = true;
              }
              if (valid0) {
                if (data.bucket_ms !== undefined) {
                  let data3 = data.bucket_ms;
                  const _errs8 = errors;
                  if (!(
                    typeof data3 == 'number' &&
                    !(data3 % 1) &&
                    !isNaN(data3) &&
                    isFinite(data3)
                  )) {
                    validate45.errors = [
                      {
                        instancePath: instancePath + '/bucket_ms',
                        schemaPath: '#/properties/bucket_ms/type',
                        keyword: 'type',
                        params: { type: 'integer' },
                        message: 'must be integer',
                      },
                    ];
                    return false;
                  }
                  if (errors === _errs8) {
                    if (typeof data3 == 'number' && isFinite(data3)) {
                      if (data3 < 1000 || isNaN(data3)) {
                        validate45.errors = [
                          {
                            instancePath: instancePath + '/bucket_ms',
                            schemaPath: '#/properties/bucket_ms/minimum',
                            keyword: 'minimum',
                            params: { comparison: '>=', limit: 1000 },
                            message: 'must be >= 1000',
                          },
                        ];
                        return false;
                      }
                    }
                  }
                  var valid0 = _errs8 === errors;
                } else {
                  var valid0 = true;
                }
                if (valid0) {
                  if (data.source !== undefined) {
                    let data4 = data.source;
                    const _errs10 = errors;
                    if (!(data4 === 'raw' || data4 === '1m')) {
                      validate45.errors = [
                        {
                          instancePath: instancePath + '/source',
                          schemaPath: '#/properties/source/enum',
                          keyword: 'enum',
                          params: { allowedValues: schema51.properties.source.enum },
                          message: 'must be equal to one of the allowed values',
                        },
                      ];
                      return false;
                    }
                    var valid0 = _errs10 === errors;
                  } else {
                    var valid0 = true;
                  }
                  if (valid0) {
                    if (data.t !== undefined) {
                      let data5 = data.t;
                      const _errs11 = errors;
                      if (errors === _errs11) {
                        if (Array.isArray(data5)) {
                          var valid1 = true;
                          const len0 = data5.length;
                          for (let i0 = 0; i0 < len0; i0++) {
                            let data6 = data5[i0];
                            const _errs13 = errors;
                            if (!(
                              typeof data6 == 'number' &&
                              !(data6 % 1) &&
                              !isNaN(data6) &&
                              isFinite(data6)
                            )) {
                              validate45.errors = [
                                {
                                  instancePath: instancePath + '/t/' + i0,
                                  schemaPath: '#/properties/t/items/type',
                                  keyword: 'type',
                                  params: { type: 'integer' },
                                  message: 'must be integer',
                                },
                              ];
                              return false;
                            }
                            var valid1 = _errs13 === errors;
                            if (!valid1) {
                              break;
                            }
                          }
                        } else {
                          validate45.errors = [
                            {
                              instancePath: instancePath + '/t',
                              schemaPath: '#/properties/t/type',
                              keyword: 'type',
                              params: { type: 'array' },
                              message: 'must be array',
                            },
                          ];
                          return false;
                        }
                      }
                      var valid0 = _errs11 === errors;
                    } else {
                      var valid0 = true;
                    }
                    if (valid0) {
                      if (data.series !== undefined) {
                        let data7 = data.series;
                        const _errs15 = errors;
                        if (errors === _errs15) {
                          if (data7 && typeof data7 == 'object' && !Array.isArray(data7)) {
                            let missing1;
                            if (
                              (data7['battery.soc'] === undefined && (missing1 = 'battery.soc')) ||
                              (data7['battery.temp'] === undefined &&
                                (missing1 = 'battery.temp')) ||
                              (data7.motor_temp_max === undefined &&
                                (missing1 = 'motor_temp_max')) ||
                              (data7.wifi_rssi === undefined && (missing1 = 'wifi_rssi')) ||
                              (data7.loc_confidence === undefined && (missing1 = 'loc_confidence'))
                            ) {
                              validate45.errors = [
                                {
                                  instancePath: instancePath + '/series',
                                  schemaPath: '#/properties/series/required',
                                  keyword: 'required',
                                  params: { missingProperty: missing1 },
                                  message: "must have required property '" + missing1 + "'",
                                },
                              ];
                              return false;
                            } else {
                              const _errs17 = errors;
                              for (const key1 in data7) {
                                if (!(
                                  key1 === 'battery.soc' ||
                                  key1 === 'battery.temp' ||
                                  key1 === 'motor_temp_max' ||
                                  key1 === 'wifi_rssi' ||
                                  key1 === 'loc_confidence'
                                )) {
                                  validate45.errors = [
                                    {
                                      instancePath: instancePath + '/series',
                                      schemaPath: '#/properties/series/additionalProperties',
                                      keyword: 'additionalProperties',
                                      params: { additionalProperty: key1 },
                                      message: 'must NOT have additional properties',
                                    },
                                  ];
                                  return false;
                                  break;
                                }
                              }
                              if (_errs17 === errors) {
                                if (data7['battery.soc'] !== undefined) {
                                  let data8 = data7['battery.soc'];
                                  const _errs18 = errors;
                                  const _errs19 = errors;
                                  if (errors === _errs19) {
                                    if (
                                      data8 &&
                                      typeof data8 == 'object' &&
                                      !Array.isArray(data8)
                                    ) {
                                      let missing2;
                                      if (
                                        (data8.avg === undefined && (missing2 = 'avg')) ||
                                        (data8.min === undefined && (missing2 = 'min')) ||
                                        (data8.max === undefined && (missing2 = 'max'))
                                      ) {
                                        validate45.errors = [
                                          {
                                            instancePath: instancePath + '/series/battery.soc',
                                            schemaPath: '#/$defs/series/required',
                                            keyword: 'required',
                                            params: { missingProperty: missing2 },
                                            message:
                                              "must have required property '" + missing2 + "'",
                                          },
                                        ];
                                        return false;
                                      } else {
                                        const _errs21 = errors;
                                        for (const key2 in data8) {
                                          if (!(
                                            key2 === 'avg' ||
                                            key2 === 'min' ||
                                            key2 === 'max'
                                          )) {
                                            validate45.errors = [
                                              {
                                                instancePath: instancePath + '/series/battery.soc',
                                                schemaPath: '#/$defs/series/additionalProperties',
                                                keyword: 'additionalProperties',
                                                params: { additionalProperty: key2 },
                                                message: 'must NOT have additional properties',
                                              },
                                            ];
                                            return false;
                                            break;
                                          }
                                        }
                                        if (_errs21 === errors) {
                                          if (data8.avg !== undefined) {
                                            let data9 = data8.avg;
                                            const _errs22 = errors;
                                            if (errors === _errs22) {
                                              if (Array.isArray(data9)) {
                                                var valid5 = true;
                                                const len1 = data9.length;
                                                for (let i1 = 0; i1 < len1; i1++) {
                                                  let data10 = data9[i1];
                                                  const _errs24 = errors;
                                                  if (!(
                                                    typeof data10 == 'number' && isFinite(data10)
                                                  )) {
                                                    validate45.errors = [
                                                      {
                                                        instancePath:
                                                          instancePath +
                                                          '/series/battery.soc/avg/' +
                                                          i1,
                                                        schemaPath:
                                                          '#/$defs/series/properties/avg/items/type',
                                                        keyword: 'type',
                                                        params: { type: 'number' },
                                                        message: 'must be number',
                                                      },
                                                    ];
                                                    return false;
                                                  }
                                                  var valid5 = _errs24 === errors;
                                                  if (!valid5) {
                                                    break;
                                                  }
                                                }
                                              } else {
                                                validate45.errors = [
                                                  {
                                                    instancePath:
                                                      instancePath + '/series/battery.soc/avg',
                                                    schemaPath:
                                                      '#/$defs/series/properties/avg/type',
                                                    keyword: 'type',
                                                    params: { type: 'array' },
                                                    message: 'must be array',
                                                  },
                                                ];
                                                return false;
                                              }
                                            }
                                            var valid4 = _errs22 === errors;
                                          } else {
                                            var valid4 = true;
                                          }
                                          if (valid4) {
                                            if (data8.min !== undefined) {
                                              let data11 = data8.min;
                                              const _errs26 = errors;
                                              if (errors === _errs26) {
                                                if (Array.isArray(data11)) {
                                                  var valid6 = true;
                                                  const len2 = data11.length;
                                                  for (let i2 = 0; i2 < len2; i2++) {
                                                    let data12 = data11[i2];
                                                    const _errs28 = errors;
                                                    if (!(
                                                      typeof data12 == 'number' && isFinite(data12)
                                                    )) {
                                                      validate45.errors = [
                                                        {
                                                          instancePath:
                                                            instancePath +
                                                            '/series/battery.soc/min/' +
                                                            i2,
                                                          schemaPath:
                                                            '#/$defs/series/properties/min/items/type',
                                                          keyword: 'type',
                                                          params: { type: 'number' },
                                                          message: 'must be number',
                                                        },
                                                      ];
                                                      return false;
                                                    }
                                                    var valid6 = _errs28 === errors;
                                                    if (!valid6) {
                                                      break;
                                                    }
                                                  }
                                                } else {
                                                  validate45.errors = [
                                                    {
                                                      instancePath:
                                                        instancePath + '/series/battery.soc/min',
                                                      schemaPath:
                                                        '#/$defs/series/properties/min/type',
                                                      keyword: 'type',
                                                      params: { type: 'array' },
                                                      message: 'must be array',
                                                    },
                                                  ];
                                                  return false;
                                                }
                                              }
                                              var valid4 = _errs26 === errors;
                                            } else {
                                              var valid4 = true;
                                            }
                                            if (valid4) {
                                              if (data8.max !== undefined) {
                                                let data13 = data8.max;
                                                const _errs30 = errors;
                                                if (errors === _errs30) {
                                                  if (Array.isArray(data13)) {
                                                    var valid7 = true;
                                                    const len3 = data13.length;
                                                    for (let i3 = 0; i3 < len3; i3++) {
                                                      let data14 = data13[i3];
                                                      const _errs32 = errors;
                                                      if (!(
                                                        typeof data14 == 'number' &&
                                                        isFinite(data14)
                                                      )) {
                                                        validate45.errors = [
                                                          {
                                                            instancePath:
                                                              instancePath +
                                                              '/series/battery.soc/max/' +
                                                              i3,
                                                            schemaPath:
                                                              '#/$defs/series/properties/max/items/type',
                                                            keyword: 'type',
                                                            params: { type: 'number' },
                                                            message: 'must be number',
                                                          },
                                                        ];
                                                        return false;
                                                      }
                                                      var valid7 = _errs32 === errors;
                                                      if (!valid7) {
                                                        break;
                                                      }
                                                    }
                                                  } else {
                                                    validate45.errors = [
                                                      {
                                                        instancePath:
                                                          instancePath + '/series/battery.soc/max',
                                                        schemaPath:
                                                          '#/$defs/series/properties/max/type',
                                                        keyword: 'type',
                                                        params: { type: 'array' },
                                                        message: 'must be array',
                                                      },
                                                    ];
                                                    return false;
                                                  }
                                                }
                                                var valid4 = _errs30 === errors;
                                              } else {
                                                var valid4 = true;
                                              }
                                            }
                                          }
                                        }
                                      }
                                    } else {
                                      validate45.errors = [
                                        {
                                          instancePath: instancePath + '/series/battery.soc',
                                          schemaPath: '#/$defs/series/type',
                                          keyword: 'type',
                                          params: { type: 'object' },
                                          message: 'must be object',
                                        },
                                      ];
                                      return false;
                                    }
                                  }
                                  var valid2 = _errs18 === errors;
                                } else {
                                  var valid2 = true;
                                }
                                if (valid2) {
                                  if (data7['battery.temp'] !== undefined) {
                                    let data15 = data7['battery.temp'];
                                    const _errs34 = errors;
                                    const _errs35 = errors;
                                    if (errors === _errs35) {
                                      if (
                                        data15 &&
                                        typeof data15 == 'object' &&
                                        !Array.isArray(data15)
                                      ) {
                                        let missing3;
                                        if (
                                          (data15.avg === undefined && (missing3 = 'avg')) ||
                                          (data15.min === undefined && (missing3 = 'min')) ||
                                          (data15.max === undefined && (missing3 = 'max'))
                                        ) {
                                          validate45.errors = [
                                            {
                                              instancePath: instancePath + '/series/battery.temp',
                                              schemaPath: '#/$defs/series/required',
                                              keyword: 'required',
                                              params: { missingProperty: missing3 },
                                              message:
                                                "must have required property '" + missing3 + "'",
                                            },
                                          ];
                                          return false;
                                        } else {
                                          const _errs37 = errors;
                                          for (const key3 in data15) {
                                            if (!(
                                              key3 === 'avg' ||
                                              key3 === 'min' ||
                                              key3 === 'max'
                                            )) {
                                              validate45.errors = [
                                                {
                                                  instancePath:
                                                    instancePath + '/series/battery.temp',
                                                  schemaPath: '#/$defs/series/additionalProperties',
                                                  keyword: 'additionalProperties',
                                                  params: { additionalProperty: key3 },
                                                  message: 'must NOT have additional properties',
                                                },
                                              ];
                                              return false;
                                              break;
                                            }
                                          }
                                          if (_errs37 === errors) {
                                            if (data15.avg !== undefined) {
                                              let data16 = data15.avg;
                                              const _errs38 = errors;
                                              if (errors === _errs38) {
                                                if (Array.isArray(data16)) {
                                                  var valid10 = true;
                                                  const len4 = data16.length;
                                                  for (let i4 = 0; i4 < len4; i4++) {
                                                    let data17 = data16[i4];
                                                    const _errs40 = errors;
                                                    if (!(
                                                      typeof data17 == 'number' && isFinite(data17)
                                                    )) {
                                                      validate45.errors = [
                                                        {
                                                          instancePath:
                                                            instancePath +
                                                            '/series/battery.temp/avg/' +
                                                            i4,
                                                          schemaPath:
                                                            '#/$defs/series/properties/avg/items/type',
                                                          keyword: 'type',
                                                          params: { type: 'number' },
                                                          message: 'must be number',
                                                        },
                                                      ];
                                                      return false;
                                                    }
                                                    var valid10 = _errs40 === errors;
                                                    if (!valid10) {
                                                      break;
                                                    }
                                                  }
                                                } else {
                                                  validate45.errors = [
                                                    {
                                                      instancePath:
                                                        instancePath + '/series/battery.temp/avg',
                                                      schemaPath:
                                                        '#/$defs/series/properties/avg/type',
                                                      keyword: 'type',
                                                      params: { type: 'array' },
                                                      message: 'must be array',
                                                    },
                                                  ];
                                                  return false;
                                                }
                                              }
                                              var valid9 = _errs38 === errors;
                                            } else {
                                              var valid9 = true;
                                            }
                                            if (valid9) {
                                              if (data15.min !== undefined) {
                                                let data18 = data15.min;
                                                const _errs42 = errors;
                                                if (errors === _errs42) {
                                                  if (Array.isArray(data18)) {
                                                    var valid11 = true;
                                                    const len5 = data18.length;
                                                    for (let i5 = 0; i5 < len5; i5++) {
                                                      let data19 = data18[i5];
                                                      const _errs44 = errors;
                                                      if (!(
                                                        typeof data19 == 'number' &&
                                                        isFinite(data19)
                                                      )) {
                                                        validate45.errors = [
                                                          {
                                                            instancePath:
                                                              instancePath +
                                                              '/series/battery.temp/min/' +
                                                              i5,
                                                            schemaPath:
                                                              '#/$defs/series/properties/min/items/type',
                                                            keyword: 'type',
                                                            params: { type: 'number' },
                                                            message: 'must be number',
                                                          },
                                                        ];
                                                        return false;
                                                      }
                                                      var valid11 = _errs44 === errors;
                                                      if (!valid11) {
                                                        break;
                                                      }
                                                    }
                                                  } else {
                                                    validate45.errors = [
                                                      {
                                                        instancePath:
                                                          instancePath + '/series/battery.temp/min',
                                                        schemaPath:
                                                          '#/$defs/series/properties/min/type',
                                                        keyword: 'type',
                                                        params: { type: 'array' },
                                                        message: 'must be array',
                                                      },
                                                    ];
                                                    return false;
                                                  }
                                                }
                                                var valid9 = _errs42 === errors;
                                              } else {
                                                var valid9 = true;
                                              }
                                              if (valid9) {
                                                if (data15.max !== undefined) {
                                                  let data20 = data15.max;
                                                  const _errs46 = errors;
                                                  if (errors === _errs46) {
                                                    if (Array.isArray(data20)) {
                                                      var valid12 = true;
                                                      const len6 = data20.length;
                                                      for (let i6 = 0; i6 < len6; i6++) {
                                                        let data21 = data20[i6];
                                                        const _errs48 = errors;
                                                        if (!(
                                                          typeof data21 == 'number' &&
                                                          isFinite(data21)
                                                        )) {
                                                          validate45.errors = [
                                                            {
                                                              instancePath:
                                                                instancePath +
                                                                '/series/battery.temp/max/' +
                                                                i6,
                                                              schemaPath:
                                                                '#/$defs/series/properties/max/items/type',
                                                              keyword: 'type',
                                                              params: { type: 'number' },
                                                              message: 'must be number',
                                                            },
                                                          ];
                                                          return false;
                                                        }
                                                        var valid12 = _errs48 === errors;
                                                        if (!valid12) {
                                                          break;
                                                        }
                                                      }
                                                    } else {
                                                      validate45.errors = [
                                                        {
                                                          instancePath:
                                                            instancePath +
                                                            '/series/battery.temp/max',
                                                          schemaPath:
                                                            '#/$defs/series/properties/max/type',
                                                          keyword: 'type',
                                                          params: { type: 'array' },
                                                          message: 'must be array',
                                                        },
                                                      ];
                                                      return false;
                                                    }
                                                  }
                                                  var valid9 = _errs46 === errors;
                                                } else {
                                                  var valid9 = true;
                                                }
                                              }
                                            }
                                          }
                                        }
                                      } else {
                                        validate45.errors = [
                                          {
                                            instancePath: instancePath + '/series/battery.temp',
                                            schemaPath: '#/$defs/series/type',
                                            keyword: 'type',
                                            params: { type: 'object' },
                                            message: 'must be object',
                                          },
                                        ];
                                        return false;
                                      }
                                    }
                                    var valid2 = _errs34 === errors;
                                  } else {
                                    var valid2 = true;
                                  }
                                  if (valid2) {
                                    if (data7.motor_temp_max !== undefined) {
                                      let data22 = data7.motor_temp_max;
                                      const _errs50 = errors;
                                      const _errs51 = errors;
                                      if (errors === _errs51) {
                                        if (
                                          data22 &&
                                          typeof data22 == 'object' &&
                                          !Array.isArray(data22)
                                        ) {
                                          let missing4;
                                          if (
                                            (data22.avg === undefined && (missing4 = 'avg')) ||
                                            (data22.min === undefined && (missing4 = 'min')) ||
                                            (data22.max === undefined && (missing4 = 'max'))
                                          ) {
                                            validate45.errors = [
                                              {
                                                instancePath:
                                                  instancePath + '/series/motor_temp_max',
                                                schemaPath: '#/$defs/series/required',
                                                keyword: 'required',
                                                params: { missingProperty: missing4 },
                                                message:
                                                  "must have required property '" + missing4 + "'",
                                              },
                                            ];
                                            return false;
                                          } else {
                                            const _errs53 = errors;
                                            for (const key4 in data22) {
                                              if (!(
                                                key4 === 'avg' ||
                                                key4 === 'min' ||
                                                key4 === 'max'
                                              )) {
                                                validate45.errors = [
                                                  {
                                                    instancePath:
                                                      instancePath + '/series/motor_temp_max',
                                                    schemaPath:
                                                      '#/$defs/series/additionalProperties',
                                                    keyword: 'additionalProperties',
                                                    params: { additionalProperty: key4 },
                                                    message: 'must NOT have additional properties',
                                                  },
                                                ];
                                                return false;
                                                break;
                                              }
                                            }
                                            if (_errs53 === errors) {
                                              if (data22.avg !== undefined) {
                                                let data23 = data22.avg;
                                                const _errs54 = errors;
                                                if (errors === _errs54) {
                                                  if (Array.isArray(data23)) {
                                                    var valid15 = true;
                                                    const len7 = data23.length;
                                                    for (let i7 = 0; i7 < len7; i7++) {
                                                      let data24 = data23[i7];
                                                      const _errs56 = errors;
                                                      if (!(
                                                        typeof data24 == 'number' &&
                                                        isFinite(data24)
                                                      )) {
                                                        validate45.errors = [
                                                          {
                                                            instancePath:
                                                              instancePath +
                                                              '/series/motor_temp_max/avg/' +
                                                              i7,
                                                            schemaPath:
                                                              '#/$defs/series/properties/avg/items/type',
                                                            keyword: 'type',
                                                            params: { type: 'number' },
                                                            message: 'must be number',
                                                          },
                                                        ];
                                                        return false;
                                                      }
                                                      var valid15 = _errs56 === errors;
                                                      if (!valid15) {
                                                        break;
                                                      }
                                                    }
                                                  } else {
                                                    validate45.errors = [
                                                      {
                                                        instancePath:
                                                          instancePath +
                                                          '/series/motor_temp_max/avg',
                                                        schemaPath:
                                                          '#/$defs/series/properties/avg/type',
                                                        keyword: 'type',
                                                        params: { type: 'array' },
                                                        message: 'must be array',
                                                      },
                                                    ];
                                                    return false;
                                                  }
                                                }
                                                var valid14 = _errs54 === errors;
                                              } else {
                                                var valid14 = true;
                                              }
                                              if (valid14) {
                                                if (data22.min !== undefined) {
                                                  let data25 = data22.min;
                                                  const _errs58 = errors;
                                                  if (errors === _errs58) {
                                                    if (Array.isArray(data25)) {
                                                      var valid16 = true;
                                                      const len8 = data25.length;
                                                      for (let i8 = 0; i8 < len8; i8++) {
                                                        let data26 = data25[i8];
                                                        const _errs60 = errors;
                                                        if (!(
                                                          typeof data26 == 'number' &&
                                                          isFinite(data26)
                                                        )) {
                                                          validate45.errors = [
                                                            {
                                                              instancePath:
                                                                instancePath +
                                                                '/series/motor_temp_max/min/' +
                                                                i8,
                                                              schemaPath:
                                                                '#/$defs/series/properties/min/items/type',
                                                              keyword: 'type',
                                                              params: { type: 'number' },
                                                              message: 'must be number',
                                                            },
                                                          ];
                                                          return false;
                                                        }
                                                        var valid16 = _errs60 === errors;
                                                        if (!valid16) {
                                                          break;
                                                        }
                                                      }
                                                    } else {
                                                      validate45.errors = [
                                                        {
                                                          instancePath:
                                                            instancePath +
                                                            '/series/motor_temp_max/min',
                                                          schemaPath:
                                                            '#/$defs/series/properties/min/type',
                                                          keyword: 'type',
                                                          params: { type: 'array' },
                                                          message: 'must be array',
                                                        },
                                                      ];
                                                      return false;
                                                    }
                                                  }
                                                  var valid14 = _errs58 === errors;
                                                } else {
                                                  var valid14 = true;
                                                }
                                                if (valid14) {
                                                  if (data22.max !== undefined) {
                                                    let data27 = data22.max;
                                                    const _errs62 = errors;
                                                    if (errors === _errs62) {
                                                      if (Array.isArray(data27)) {
                                                        var valid17 = true;
                                                        const len9 = data27.length;
                                                        for (let i9 = 0; i9 < len9; i9++) {
                                                          let data28 = data27[i9];
                                                          const _errs64 = errors;
                                                          if (!(
                                                            typeof data28 == 'number' &&
                                                            isFinite(data28)
                                                          )) {
                                                            validate45.errors = [
                                                              {
                                                                instancePath:
                                                                  instancePath +
                                                                  '/series/motor_temp_max/max/' +
                                                                  i9,
                                                                schemaPath:
                                                                  '#/$defs/series/properties/max/items/type',
                                                                keyword: 'type',
                                                                params: { type: 'number' },
                                                                message: 'must be number',
                                                              },
                                                            ];
                                                            return false;
                                                          }
                                                          var valid17 = _errs64 === errors;
                                                          if (!valid17) {
                                                            break;
                                                          }
                                                        }
                                                      } else {
                                                        validate45.errors = [
                                                          {
                                                            instancePath:
                                                              instancePath +
                                                              '/series/motor_temp_max/max',
                                                            schemaPath:
                                                              '#/$defs/series/properties/max/type',
                                                            keyword: 'type',
                                                            params: { type: 'array' },
                                                            message: 'must be array',
                                                          },
                                                        ];
                                                        return false;
                                                      }
                                                    }
                                                    var valid14 = _errs62 === errors;
                                                  } else {
                                                    var valid14 = true;
                                                  }
                                                }
                                              }
                                            }
                                          }
                                        } else {
                                          validate45.errors = [
                                            {
                                              instancePath: instancePath + '/series/motor_temp_max',
                                              schemaPath: '#/$defs/series/type',
                                              keyword: 'type',
                                              params: { type: 'object' },
                                              message: 'must be object',
                                            },
                                          ];
                                          return false;
                                        }
                                      }
                                      var valid2 = _errs50 === errors;
                                    } else {
                                      var valid2 = true;
                                    }
                                    if (valid2) {
                                      if (data7.wifi_rssi !== undefined) {
                                        let data29 = data7.wifi_rssi;
                                        const _errs66 = errors;
                                        const _errs67 = errors;
                                        if (errors === _errs67) {
                                          if (
                                            data29 &&
                                            typeof data29 == 'object' &&
                                            !Array.isArray(data29)
                                          ) {
                                            let missing5;
                                            if (
                                              (data29.avg === undefined && (missing5 = 'avg')) ||
                                              (data29.min === undefined && (missing5 = 'min')) ||
                                              (data29.max === undefined && (missing5 = 'max'))
                                            ) {
                                              validate45.errors = [
                                                {
                                                  instancePath: instancePath + '/series/wifi_rssi',
                                                  schemaPath: '#/$defs/series/required',
                                                  keyword: 'required',
                                                  params: { missingProperty: missing5 },
                                                  message:
                                                    "must have required property '" +
                                                    missing5 +
                                                    "'",
                                                },
                                              ];
                                              return false;
                                            } else {
                                              const _errs69 = errors;
                                              for (const key5 in data29) {
                                                if (!(
                                                  key5 === 'avg' ||
                                                  key5 === 'min' ||
                                                  key5 === 'max'
                                                )) {
                                                  validate45.errors = [
                                                    {
                                                      instancePath:
                                                        instancePath + '/series/wifi_rssi',
                                                      schemaPath:
                                                        '#/$defs/series/additionalProperties',
                                                      keyword: 'additionalProperties',
                                                      params: { additionalProperty: key5 },
                                                      message:
                                                        'must NOT have additional properties',
                                                    },
                                                  ];
                                                  return false;
                                                  break;
                                                }
                                              }
                                              if (_errs69 === errors) {
                                                if (data29.avg !== undefined) {
                                                  let data30 = data29.avg;
                                                  const _errs70 = errors;
                                                  if (errors === _errs70) {
                                                    if (Array.isArray(data30)) {
                                                      var valid20 = true;
                                                      const len10 = data30.length;
                                                      for (let i10 = 0; i10 < len10; i10++) {
                                                        let data31 = data30[i10];
                                                        const _errs72 = errors;
                                                        if (!(
                                                          typeof data31 == 'number' &&
                                                          isFinite(data31)
                                                        )) {
                                                          validate45.errors = [
                                                            {
                                                              instancePath:
                                                                instancePath +
                                                                '/series/wifi_rssi/avg/' +
                                                                i10,
                                                              schemaPath:
                                                                '#/$defs/series/properties/avg/items/type',
                                                              keyword: 'type',
                                                              params: { type: 'number' },
                                                              message: 'must be number',
                                                            },
                                                          ];
                                                          return false;
                                                        }
                                                        var valid20 = _errs72 === errors;
                                                        if (!valid20) {
                                                          break;
                                                        }
                                                      }
                                                    } else {
                                                      validate45.errors = [
                                                        {
                                                          instancePath:
                                                            instancePath + '/series/wifi_rssi/avg',
                                                          schemaPath:
                                                            '#/$defs/series/properties/avg/type',
                                                          keyword: 'type',
                                                          params: { type: 'array' },
                                                          message: 'must be array',
                                                        },
                                                      ];
                                                      return false;
                                                    }
                                                  }
                                                  var valid19 = _errs70 === errors;
                                                } else {
                                                  var valid19 = true;
                                                }
                                                if (valid19) {
                                                  if (data29.min !== undefined) {
                                                    let data32 = data29.min;
                                                    const _errs74 = errors;
                                                    if (errors === _errs74) {
                                                      if (Array.isArray(data32)) {
                                                        var valid21 = true;
                                                        const len11 = data32.length;
                                                        for (let i11 = 0; i11 < len11; i11++) {
                                                          let data33 = data32[i11];
                                                          const _errs76 = errors;
                                                          if (!(
                                                            typeof data33 == 'number' &&
                                                            isFinite(data33)
                                                          )) {
                                                            validate45.errors = [
                                                              {
                                                                instancePath:
                                                                  instancePath +
                                                                  '/series/wifi_rssi/min/' +
                                                                  i11,
                                                                schemaPath:
                                                                  '#/$defs/series/properties/min/items/type',
                                                                keyword: 'type',
                                                                params: { type: 'number' },
                                                                message: 'must be number',
                                                              },
                                                            ];
                                                            return false;
                                                          }
                                                          var valid21 = _errs76 === errors;
                                                          if (!valid21) {
                                                            break;
                                                          }
                                                        }
                                                      } else {
                                                        validate45.errors = [
                                                          {
                                                            instancePath:
                                                              instancePath +
                                                              '/series/wifi_rssi/min',
                                                            schemaPath:
                                                              '#/$defs/series/properties/min/type',
                                                            keyword: 'type',
                                                            params: { type: 'array' },
                                                            message: 'must be array',
                                                          },
                                                        ];
                                                        return false;
                                                      }
                                                    }
                                                    var valid19 = _errs74 === errors;
                                                  } else {
                                                    var valid19 = true;
                                                  }
                                                  if (valid19) {
                                                    if (data29.max !== undefined) {
                                                      let data34 = data29.max;
                                                      const _errs78 = errors;
                                                      if (errors === _errs78) {
                                                        if (Array.isArray(data34)) {
                                                          var valid22 = true;
                                                          const len12 = data34.length;
                                                          for (let i12 = 0; i12 < len12; i12++) {
                                                            let data35 = data34[i12];
                                                            const _errs80 = errors;
                                                            if (!(
                                                              typeof data35 == 'number' &&
                                                              isFinite(data35)
                                                            )) {
                                                              validate45.errors = [
                                                                {
                                                                  instancePath:
                                                                    instancePath +
                                                                    '/series/wifi_rssi/max/' +
                                                                    i12,
                                                                  schemaPath:
                                                                    '#/$defs/series/properties/max/items/type',
                                                                  keyword: 'type',
                                                                  params: { type: 'number' },
                                                                  message: 'must be number',
                                                                },
                                                              ];
                                                              return false;
                                                            }
                                                            var valid22 = _errs80 === errors;
                                                            if (!valid22) {
                                                              break;
                                                            }
                                                          }
                                                        } else {
                                                          validate45.errors = [
                                                            {
                                                              instancePath:
                                                                instancePath +
                                                                '/series/wifi_rssi/max',
                                                              schemaPath:
                                                                '#/$defs/series/properties/max/type',
                                                              keyword: 'type',
                                                              params: { type: 'array' },
                                                              message: 'must be array',
                                                            },
                                                          ];
                                                          return false;
                                                        }
                                                      }
                                                      var valid19 = _errs78 === errors;
                                                    } else {
                                                      var valid19 = true;
                                                    }
                                                  }
                                                }
                                              }
                                            }
                                          } else {
                                            validate45.errors = [
                                              {
                                                instancePath: instancePath + '/series/wifi_rssi',
                                                schemaPath: '#/$defs/series/type',
                                                keyword: 'type',
                                                params: { type: 'object' },
                                                message: 'must be object',
                                              },
                                            ];
                                            return false;
                                          }
                                        }
                                        var valid2 = _errs66 === errors;
                                      } else {
                                        var valid2 = true;
                                      }
                                      if (valid2) {
                                        if (data7.loc_confidence !== undefined) {
                                          let data36 = data7.loc_confidence;
                                          const _errs82 = errors;
                                          const _errs83 = errors;
                                          if (errors === _errs83) {
                                            if (
                                              data36 &&
                                              typeof data36 == 'object' &&
                                              !Array.isArray(data36)
                                            ) {
                                              let missing6;
                                              if (
                                                (data36.avg === undefined && (missing6 = 'avg')) ||
                                                (data36.min === undefined && (missing6 = 'min')) ||
                                                (data36.max === undefined && (missing6 = 'max'))
                                              ) {
                                                validate45.errors = [
                                                  {
                                                    instancePath:
                                                      instancePath + '/series/loc_confidence',
                                                    schemaPath: '#/$defs/series/required',
                                                    keyword: 'required',
                                                    params: { missingProperty: missing6 },
                                                    message:
                                                      "must have required property '" +
                                                      missing6 +
                                                      "'",
                                                  },
                                                ];
                                                return false;
                                              } else {
                                                const _errs85 = errors;
                                                for (const key6 in data36) {
                                                  if (!(
                                                    key6 === 'avg' ||
                                                    key6 === 'min' ||
                                                    key6 === 'max'
                                                  )) {
                                                    validate45.errors = [
                                                      {
                                                        instancePath:
                                                          instancePath + '/series/loc_confidence',
                                                        schemaPath:
                                                          '#/$defs/series/additionalProperties',
                                                        keyword: 'additionalProperties',
                                                        params: { additionalProperty: key6 },
                                                        message:
                                                          'must NOT have additional properties',
                                                      },
                                                    ];
                                                    return false;
                                                    break;
                                                  }
                                                }
                                                if (_errs85 === errors) {
                                                  if (data36.avg !== undefined) {
                                                    let data37 = data36.avg;
                                                    const _errs86 = errors;
                                                    if (errors === _errs86) {
                                                      if (Array.isArray(data37)) {
                                                        var valid25 = true;
                                                        const len13 = data37.length;
                                                        for (let i13 = 0; i13 < len13; i13++) {
                                                          let data38 = data37[i13];
                                                          const _errs88 = errors;
                                                          if (!(
                                                            typeof data38 == 'number' &&
                                                            isFinite(data38)
                                                          )) {
                                                            validate45.errors = [
                                                              {
                                                                instancePath:
                                                                  instancePath +
                                                                  '/series/loc_confidence/avg/' +
                                                                  i13,
                                                                schemaPath:
                                                                  '#/$defs/series/properties/avg/items/type',
                                                                keyword: 'type',
                                                                params: { type: 'number' },
                                                                message: 'must be number',
                                                              },
                                                            ];
                                                            return false;
                                                          }
                                                          var valid25 = _errs88 === errors;
                                                          if (!valid25) {
                                                            break;
                                                          }
                                                        }
                                                      } else {
                                                        validate45.errors = [
                                                          {
                                                            instancePath:
                                                              instancePath +
                                                              '/series/loc_confidence/avg',
                                                            schemaPath:
                                                              '#/$defs/series/properties/avg/type',
                                                            keyword: 'type',
                                                            params: { type: 'array' },
                                                            message: 'must be array',
                                                          },
                                                        ];
                                                        return false;
                                                      }
                                                    }
                                                    var valid24 = _errs86 === errors;
                                                  } else {
                                                    var valid24 = true;
                                                  }
                                                  if (valid24) {
                                                    if (data36.min !== undefined) {
                                                      let data39 = data36.min;
                                                      const _errs90 = errors;
                                                      if (errors === _errs90) {
                                                        if (Array.isArray(data39)) {
                                                          var valid26 = true;
                                                          const len14 = data39.length;
                                                          for (let i14 = 0; i14 < len14; i14++) {
                                                            let data40 = data39[i14];
                                                            const _errs92 = errors;
                                                            if (!(
                                                              typeof data40 == 'number' &&
                                                              isFinite(data40)
                                                            )) {
                                                              validate45.errors = [
                                                                {
                                                                  instancePath:
                                                                    instancePath +
                                                                    '/series/loc_confidence/min/' +
                                                                    i14,
                                                                  schemaPath:
                                                                    '#/$defs/series/properties/min/items/type',
                                                                  keyword: 'type',
                                                                  params: { type: 'number' },
                                                                  message: 'must be number',
                                                                },
                                                              ];
                                                              return false;
                                                            }
                                                            var valid26 = _errs92 === errors;
                                                            if (!valid26) {
                                                              break;
                                                            }
                                                          }
                                                        } else {
                                                          validate45.errors = [
                                                            {
                                                              instancePath:
                                                                instancePath +
                                                                '/series/loc_confidence/min',
                                                              schemaPath:
                                                                '#/$defs/series/properties/min/type',
                                                              keyword: 'type',
                                                              params: { type: 'array' },
                                                              message: 'must be array',
                                                            },
                                                          ];
                                                          return false;
                                                        }
                                                      }
                                                      var valid24 = _errs90 === errors;
                                                    } else {
                                                      var valid24 = true;
                                                    }
                                                    if (valid24) {
                                                      if (data36.max !== undefined) {
                                                        let data41 = data36.max;
                                                        const _errs94 = errors;
                                                        if (errors === _errs94) {
                                                          if (Array.isArray(data41)) {
                                                            var valid27 = true;
                                                            const len15 = data41.length;
                                                            for (let i15 = 0; i15 < len15; i15++) {
                                                              let data42 = data41[i15];
                                                              const _errs96 = errors;
                                                              if (!(
                                                                typeof data42 == 'number' &&
                                                                isFinite(data42)
                                                              )) {
                                                                validate45.errors = [
                                                                  {
                                                                    instancePath:
                                                                      instancePath +
                                                                      '/series/loc_confidence/max/' +
                                                                      i15,
                                                                    schemaPath:
                                                                      '#/$defs/series/properties/max/items/type',
                                                                    keyword: 'type',
                                                                    params: { type: 'number' },
                                                                    message: 'must be number',
                                                                  },
                                                                ];
                                                                return false;
                                                              }
                                                              var valid27 = _errs96 === errors;
                                                              if (!valid27) {
                                                                break;
                                                              }
                                                            }
                                                          } else {
                                                            validate45.errors = [
                                                              {
                                                                instancePath:
                                                                  instancePath +
                                                                  '/series/loc_confidence/max',
                                                                schemaPath:
                                                                  '#/$defs/series/properties/max/type',
                                                                keyword: 'type',
                                                                params: { type: 'array' },
                                                                message: 'must be array',
                                                              },
                                                            ];
                                                            return false;
                                                          }
                                                        }
                                                        var valid24 = _errs94 === errors;
                                                      } else {
                                                        var valid24 = true;
                                                      }
                                                    }
                                                  }
                                                }
                                              }
                                            } else {
                                              validate45.errors = [
                                                {
                                                  instancePath:
                                                    instancePath + '/series/loc_confidence',
                                                  schemaPath: '#/$defs/series/type',
                                                  keyword: 'type',
                                                  params: { type: 'object' },
                                                  message: 'must be object',
                                                },
                                              ];
                                              return false;
                                            }
                                          }
                                          var valid2 = _errs82 === errors;
                                        } else {
                                          var valid2 = true;
                                        }
                                      }
                                    }
                                  }
                                }
                              }
                            }
                          } else {
                            validate45.errors = [
                              {
                                instancePath: instancePath + '/series',
                                schemaPath: '#/properties/series/type',
                                keyword: 'type',
                                params: { type: 'object' },
                                message: 'must be object',
                              },
                            ];
                            return false;
                          }
                        }
                        var valid0 = _errs15 === errors;
                      } else {
                        var valid0 = true;
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    } else {
      validate45.errors = [
        {
          instancePath,
          schemaPath: '#/type',
          keyword: 'type',
          params: { type: 'object' },
          message: 'must be object',
        },
      ];
      return false;
    }
  }
  validate45.errors = vErrors;
  return errors === 0;
}
validate45.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const isFleetKpis = validate46;
const schema57 = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: 'https://rfcc.local/schemas/kpis.schema.json',
  title: 'FleetKpis',
  description:
    'GET /api/kpis?minutes=N. Fleet KPIs over the last N minutes (default 60). Ratios are 0-1, or null before there is any data.',
  type: 'object',
  additionalProperties: false,
  required: [
    'window_minutes',
    'robots',
    'availability',
    'utilization',
    'alarms_per_hour',
    'distance_km',
    'tasks_done',
    'tasks_per_hour',
    'time_to_assign_s',
    'energy_per_task_pct',
  ],
  properties: {
    window_minutes: { type: 'integer' },
    robots: { type: 'integer', description: 'Robots that reported in the window' },
    availability: {
      type: ['number', 'null'],
      minimum: 0,
      maximum: 1,
      description: 'Share of robot-time online and not faulted or e-stopped',
    },
    utilization: {
      type: ['number', 'null'],
      minimum: 0,
      maximum: 1,
      description: 'Share of online time spent navigating or working',
    },
    alarms_per_hour: { type: 'number', minimum: 0 },
    distance_km: {
      type: 'number',
      minimum: 0,
      description: 'Distance travelled by the whole fleet',
    },
    tasks_done: {
      type: 'integer',
      minimum: 0,
      description: 'PICK and MOVE_TOTE tasks finished in the window',
    },
    tasks_per_hour: { type: 'number', minimum: 0 },
    time_to_assign_s: {
      type: ['number', 'null'],
      minimum: 0,
      description: 'Mean seconds from created to assigned',
    },
    energy_per_task_pct: {
      type: ['number', 'null'],
      minimum: 0,
      description: 'Mean battery % used per finished task',
    },
  },
};
function validate46(
  data,
  { instancePath = '', parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="https://rfcc.local/schemas/kpis.schema.json" */ let vErrors = null;
  let errors = 0;
  const evaluated0 = validate46.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (errors === 0) {
    if (data && typeof data == 'object' && !Array.isArray(data)) {
      let missing0;
      if (
        (data.window_minutes === undefined && (missing0 = 'window_minutes')) ||
        (data.robots === undefined && (missing0 = 'robots')) ||
        (data.availability === undefined && (missing0 = 'availability')) ||
        (data.utilization === undefined && (missing0 = 'utilization')) ||
        (data.alarms_per_hour === undefined && (missing0 = 'alarms_per_hour')) ||
        (data.distance_km === undefined && (missing0 = 'distance_km')) ||
        (data.tasks_done === undefined && (missing0 = 'tasks_done')) ||
        (data.tasks_per_hour === undefined && (missing0 = 'tasks_per_hour')) ||
        (data.time_to_assign_s === undefined && (missing0 = 'time_to_assign_s')) ||
        (data.energy_per_task_pct === undefined && (missing0 = 'energy_per_task_pct'))
      ) {
        validate46.errors = [
          {
            instancePath,
            schemaPath: '#/required',
            keyword: 'required',
            params: { missingProperty: missing0 },
            message: "must have required property '" + missing0 + "'",
          },
        ];
        return false;
      } else {
        const _errs1 = errors;
        for (const key0 in data) {
          if (!func1.call(schema57.properties, key0)) {
            validate46.errors = [
              {
                instancePath,
                schemaPath: '#/additionalProperties',
                keyword: 'additionalProperties',
                params: { additionalProperty: key0 },
                message: 'must NOT have additional properties',
              },
            ];
            return false;
            break;
          }
        }
        if (_errs1 === errors) {
          if (data.window_minutes !== undefined) {
            let data0 = data.window_minutes;
            const _errs2 = errors;
            if (!(typeof data0 == 'number' && !(data0 % 1) && !isNaN(data0) && isFinite(data0))) {
              validate46.errors = [
                {
                  instancePath: instancePath + '/window_minutes',
                  schemaPath: '#/properties/window_minutes/type',
                  keyword: 'type',
                  params: { type: 'integer' },
                  message: 'must be integer',
                },
              ];
              return false;
            }
            var valid0 = _errs2 === errors;
          } else {
            var valid0 = true;
          }
          if (valid0) {
            if (data.robots !== undefined) {
              let data1 = data.robots;
              const _errs4 = errors;
              if (!(typeof data1 == 'number' && !(data1 % 1) && !isNaN(data1) && isFinite(data1))) {
                validate46.errors = [
                  {
                    instancePath: instancePath + '/robots',
                    schemaPath: '#/properties/robots/type',
                    keyword: 'type',
                    params: { type: 'integer' },
                    message: 'must be integer',
                  },
                ];
                return false;
              }
              var valid0 = _errs4 === errors;
            } else {
              var valid0 = true;
            }
            if (valid0) {
              if (data.availability !== undefined) {
                let data2 = data.availability;
                const _errs6 = errors;
                if (!(typeof data2 == 'number' && isFinite(data2)) && data2 !== null) {
                  validate46.errors = [
                    {
                      instancePath: instancePath + '/availability',
                      schemaPath: '#/properties/availability/type',
                      keyword: 'type',
                      params: { type: schema57.properties.availability.type },
                      message: 'must be number,null',
                    },
                  ];
                  return false;
                }
                if (errors === _errs6) {
                  if (typeof data2 == 'number' && isFinite(data2)) {
                    if (data2 > 1 || isNaN(data2)) {
                      validate46.errors = [
                        {
                          instancePath: instancePath + '/availability',
                          schemaPath: '#/properties/availability/maximum',
                          keyword: 'maximum',
                          params: { comparison: '<=', limit: 1 },
                          message: 'must be <= 1',
                        },
                      ];
                      return false;
                    } else {
                      if (data2 < 0 || isNaN(data2)) {
                        validate46.errors = [
                          {
                            instancePath: instancePath + '/availability',
                            schemaPath: '#/properties/availability/minimum',
                            keyword: 'minimum',
                            params: { comparison: '>=', limit: 0 },
                            message: 'must be >= 0',
                          },
                        ];
                        return false;
                      }
                    }
                  }
                }
                var valid0 = _errs6 === errors;
              } else {
                var valid0 = true;
              }
              if (valid0) {
                if (data.utilization !== undefined) {
                  let data3 = data.utilization;
                  const _errs8 = errors;
                  if (!(typeof data3 == 'number' && isFinite(data3)) && data3 !== null) {
                    validate46.errors = [
                      {
                        instancePath: instancePath + '/utilization',
                        schemaPath: '#/properties/utilization/type',
                        keyword: 'type',
                        params: { type: schema57.properties.utilization.type },
                        message: 'must be number,null',
                      },
                    ];
                    return false;
                  }
                  if (errors === _errs8) {
                    if (typeof data3 == 'number' && isFinite(data3)) {
                      if (data3 > 1 || isNaN(data3)) {
                        validate46.errors = [
                          {
                            instancePath: instancePath + '/utilization',
                            schemaPath: '#/properties/utilization/maximum',
                            keyword: 'maximum',
                            params: { comparison: '<=', limit: 1 },
                            message: 'must be <= 1',
                          },
                        ];
                        return false;
                      } else {
                        if (data3 < 0 || isNaN(data3)) {
                          validate46.errors = [
                            {
                              instancePath: instancePath + '/utilization',
                              schemaPath: '#/properties/utilization/minimum',
                              keyword: 'minimum',
                              params: { comparison: '>=', limit: 0 },
                              message: 'must be >= 0',
                            },
                          ];
                          return false;
                        }
                      }
                    }
                  }
                  var valid0 = _errs8 === errors;
                } else {
                  var valid0 = true;
                }
                if (valid0) {
                  if (data.alarms_per_hour !== undefined) {
                    let data4 = data.alarms_per_hour;
                    const _errs10 = errors;
                    if (errors === _errs10) {
                      if (typeof data4 == 'number' && isFinite(data4)) {
                        if (data4 < 0 || isNaN(data4)) {
                          validate46.errors = [
                            {
                              instancePath: instancePath + '/alarms_per_hour',
                              schemaPath: '#/properties/alarms_per_hour/minimum',
                              keyword: 'minimum',
                              params: { comparison: '>=', limit: 0 },
                              message: 'must be >= 0',
                            },
                          ];
                          return false;
                        }
                      } else {
                        validate46.errors = [
                          {
                            instancePath: instancePath + '/alarms_per_hour',
                            schemaPath: '#/properties/alarms_per_hour/type',
                            keyword: 'type',
                            params: { type: 'number' },
                            message: 'must be number',
                          },
                        ];
                        return false;
                      }
                    }
                    var valid0 = _errs10 === errors;
                  } else {
                    var valid0 = true;
                  }
                  if (valid0) {
                    if (data.distance_km !== undefined) {
                      let data5 = data.distance_km;
                      const _errs12 = errors;
                      if (errors === _errs12) {
                        if (typeof data5 == 'number' && isFinite(data5)) {
                          if (data5 < 0 || isNaN(data5)) {
                            validate46.errors = [
                              {
                                instancePath: instancePath + '/distance_km',
                                schemaPath: '#/properties/distance_km/minimum',
                                keyword: 'minimum',
                                params: { comparison: '>=', limit: 0 },
                                message: 'must be >= 0',
                              },
                            ];
                            return false;
                          }
                        } else {
                          validate46.errors = [
                            {
                              instancePath: instancePath + '/distance_km',
                              schemaPath: '#/properties/distance_km/type',
                              keyword: 'type',
                              params: { type: 'number' },
                              message: 'must be number',
                            },
                          ];
                          return false;
                        }
                      }
                      var valid0 = _errs12 === errors;
                    } else {
                      var valid0 = true;
                    }
                    if (valid0) {
                      if (data.tasks_done !== undefined) {
                        let data6 = data.tasks_done;
                        const _errs14 = errors;
                        if (!(
                          typeof data6 == 'number' &&
                          !(data6 % 1) &&
                          !isNaN(data6) &&
                          isFinite(data6)
                        )) {
                          validate46.errors = [
                            {
                              instancePath: instancePath + '/tasks_done',
                              schemaPath: '#/properties/tasks_done/type',
                              keyword: 'type',
                              params: { type: 'integer' },
                              message: 'must be integer',
                            },
                          ];
                          return false;
                        }
                        if (errors === _errs14) {
                          if (typeof data6 == 'number' && isFinite(data6)) {
                            if (data6 < 0 || isNaN(data6)) {
                              validate46.errors = [
                                {
                                  instancePath: instancePath + '/tasks_done',
                                  schemaPath: '#/properties/tasks_done/minimum',
                                  keyword: 'minimum',
                                  params: { comparison: '>=', limit: 0 },
                                  message: 'must be >= 0',
                                },
                              ];
                              return false;
                            }
                          }
                        }
                        var valid0 = _errs14 === errors;
                      } else {
                        var valid0 = true;
                      }
                      if (valid0) {
                        if (data.tasks_per_hour !== undefined) {
                          let data7 = data.tasks_per_hour;
                          const _errs16 = errors;
                          if (errors === _errs16) {
                            if (typeof data7 == 'number' && isFinite(data7)) {
                              if (data7 < 0 || isNaN(data7)) {
                                validate46.errors = [
                                  {
                                    instancePath: instancePath + '/tasks_per_hour',
                                    schemaPath: '#/properties/tasks_per_hour/minimum',
                                    keyword: 'minimum',
                                    params: { comparison: '>=', limit: 0 },
                                    message: 'must be >= 0',
                                  },
                                ];
                                return false;
                              }
                            } else {
                              validate46.errors = [
                                {
                                  instancePath: instancePath + '/tasks_per_hour',
                                  schemaPath: '#/properties/tasks_per_hour/type',
                                  keyword: 'type',
                                  params: { type: 'number' },
                                  message: 'must be number',
                                },
                              ];
                              return false;
                            }
                          }
                          var valid0 = _errs16 === errors;
                        } else {
                          var valid0 = true;
                        }
                        if (valid0) {
                          if (data.time_to_assign_s !== undefined) {
                            let data8 = data.time_to_assign_s;
                            const _errs18 = errors;
                            if (!(typeof data8 == 'number' && isFinite(data8)) && data8 !== null) {
                              validate46.errors = [
                                {
                                  instancePath: instancePath + '/time_to_assign_s',
                                  schemaPath: '#/properties/time_to_assign_s/type',
                                  keyword: 'type',
                                  params: { type: schema57.properties.time_to_assign_s.type },
                                  message: 'must be number,null',
                                },
                              ];
                              return false;
                            }
                            if (errors === _errs18) {
                              if (typeof data8 == 'number' && isFinite(data8)) {
                                if (data8 < 0 || isNaN(data8)) {
                                  validate46.errors = [
                                    {
                                      instancePath: instancePath + '/time_to_assign_s',
                                      schemaPath: '#/properties/time_to_assign_s/minimum',
                                      keyword: 'minimum',
                                      params: { comparison: '>=', limit: 0 },
                                      message: 'must be >= 0',
                                    },
                                  ];
                                  return false;
                                }
                              }
                            }
                            var valid0 = _errs18 === errors;
                          } else {
                            var valid0 = true;
                          }
                          if (valid0) {
                            if (data.energy_per_task_pct !== undefined) {
                              let data9 = data.energy_per_task_pct;
                              const _errs20 = errors;
                              if (
                                !(typeof data9 == 'number' && isFinite(data9)) &&
                                data9 !== null
                              ) {
                                validate46.errors = [
                                  {
                                    instancePath: instancePath + '/energy_per_task_pct',
                                    schemaPath: '#/properties/energy_per_task_pct/type',
                                    keyword: 'type',
                                    params: { type: schema57.properties.energy_per_task_pct.type },
                                    message: 'must be number,null',
                                  },
                                ];
                                return false;
                              }
                              if (errors === _errs20) {
                                if (typeof data9 == 'number' && isFinite(data9)) {
                                  if (data9 < 0 || isNaN(data9)) {
                                    validate46.errors = [
                                      {
                                        instancePath: instancePath + '/energy_per_task_pct',
                                        schemaPath: '#/properties/energy_per_task_pct/minimum',
                                        keyword: 'minimum',
                                        params: { comparison: '>=', limit: 0 },
                                        message: 'must be >= 0',
                                      },
                                    ];
                                    return false;
                                  }
                                }
                              }
                              var valid0 = _errs20 === errors;
                            } else {
                              var valid0 = true;
                            }
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    } else {
      validate46.errors = [
        {
          instancePath,
          schemaPath: '#/type',
          keyword: 'type',
          params: { type: 'object' },
          message: 'must be object',
        },
      ];
      return false;
    }
  }
  validate46.errors = vErrors;
  return errors === 0;
}
validate46.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const isAuditLog = validate47;
const schema58 = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: 'https://rfcc.local/schemas/audit.schema.json',
  title: 'AuditLog',
  description:
    "GET /api/audit?limit=N&robot_id=ID&scope=operator|all. Newest first. scope=operator (the default) lists what people did; all adds the dispatcher's and robots' task changes.",
  type: 'object',
  additionalProperties: false,
  required: ['entries'],
  properties: { entries: { type: 'array', items: { $ref: '#/$defs/entry' } } },
  $defs: {
    entry: {
      type: 'object',
      additionalProperties: false,
      required: ['time', 'kind', 'actor', 'robot_id', 'ref', 'summary'],
      properties: {
        time: { type: 'integer' },
        kind: { type: 'string', description: 'e.g. command.issued, task.assigned, alarm.acked' },
        actor: {
          type: 'string',
          description: 'Operator name, or dispatcher / generator / a robot id',
        },
        robot_id: { type: ['string', 'null'] },
        ref: { type: ['string', 'null'], description: 'Task, command, alarm or incident id' },
        summary: { type: 'string' },
      },
    },
  },
};
const schema59 = {
  type: 'object',
  additionalProperties: false,
  required: ['time', 'kind', 'actor', 'robot_id', 'ref', 'summary'],
  properties: {
    time: { type: 'integer' },
    kind: { type: 'string', description: 'e.g. command.issued, task.assigned, alarm.acked' },
    actor: { type: 'string', description: 'Operator name, or dispatcher / generator / a robot id' },
    robot_id: { type: ['string', 'null'] },
    ref: { type: ['string', 'null'], description: 'Task, command, alarm or incident id' },
    summary: { type: 'string' },
  },
};
function validate47(
  data,
  { instancePath = '', parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="https://rfcc.local/schemas/audit.schema.json" */ let vErrors = null;
  let errors = 0;
  const evaluated0 = validate47.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (errors === 0) {
    if (data && typeof data == 'object' && !Array.isArray(data)) {
      let missing0;
      if (data.entries === undefined && (missing0 = 'entries')) {
        validate47.errors = [
          {
            instancePath,
            schemaPath: '#/required',
            keyword: 'required',
            params: { missingProperty: missing0 },
            message: "must have required property '" + missing0 + "'",
          },
        ];
        return false;
      } else {
        const _errs1 = errors;
        for (const key0 in data) {
          if (!(key0 === 'entries')) {
            validate47.errors = [
              {
                instancePath,
                schemaPath: '#/additionalProperties',
                keyword: 'additionalProperties',
                params: { additionalProperty: key0 },
                message: 'must NOT have additional properties',
              },
            ];
            return false;
            break;
          }
        }
        if (_errs1 === errors) {
          if (data.entries !== undefined) {
            let data0 = data.entries;
            const _errs2 = errors;
            if (errors === _errs2) {
              if (Array.isArray(data0)) {
                var valid1 = true;
                const len0 = data0.length;
                for (let i0 = 0; i0 < len0; i0++) {
                  let data1 = data0[i0];
                  const _errs4 = errors;
                  const _errs5 = errors;
                  if (errors === _errs5) {
                    if (data1 && typeof data1 == 'object' && !Array.isArray(data1)) {
                      let missing1;
                      if (
                        (data1.time === undefined && (missing1 = 'time')) ||
                        (data1.kind === undefined && (missing1 = 'kind')) ||
                        (data1.actor === undefined && (missing1 = 'actor')) ||
                        (data1.robot_id === undefined && (missing1 = 'robot_id')) ||
                        (data1.ref === undefined && (missing1 = 'ref')) ||
                        (data1.summary === undefined && (missing1 = 'summary'))
                      ) {
                        validate47.errors = [
                          {
                            instancePath: instancePath + '/entries/' + i0,
                            schemaPath: '#/$defs/entry/required',
                            keyword: 'required',
                            params: { missingProperty: missing1 },
                            message: "must have required property '" + missing1 + "'",
                          },
                        ];
                        return false;
                      } else {
                        const _errs7 = errors;
                        for (const key1 in data1) {
                          if (!(
                            key1 === 'time' ||
                            key1 === 'kind' ||
                            key1 === 'actor' ||
                            key1 === 'robot_id' ||
                            key1 === 'ref' ||
                            key1 === 'summary'
                          )) {
                            validate47.errors = [
                              {
                                instancePath: instancePath + '/entries/' + i0,
                                schemaPath: '#/$defs/entry/additionalProperties',
                                keyword: 'additionalProperties',
                                params: { additionalProperty: key1 },
                                message: 'must NOT have additional properties',
                              },
                            ];
                            return false;
                            break;
                          }
                        }
                        if (_errs7 === errors) {
                          if (data1.time !== undefined) {
                            let data2 = data1.time;
                            const _errs8 = errors;
                            if (!(
                              typeof data2 == 'number' &&
                              !(data2 % 1) &&
                              !isNaN(data2) &&
                              isFinite(data2)
                            )) {
                              validate47.errors = [
                                {
                                  instancePath: instancePath + '/entries/' + i0 + '/time',
                                  schemaPath: '#/$defs/entry/properties/time/type',
                                  keyword: 'type',
                                  params: { type: 'integer' },
                                  message: 'must be integer',
                                },
                              ];
                              return false;
                            }
                            var valid3 = _errs8 === errors;
                          } else {
                            var valid3 = true;
                          }
                          if (valid3) {
                            if (data1.kind !== undefined) {
                              const _errs10 = errors;
                              if (typeof data1.kind !== 'string') {
                                validate47.errors = [
                                  {
                                    instancePath: instancePath + '/entries/' + i0 + '/kind',
                                    schemaPath: '#/$defs/entry/properties/kind/type',
                                    keyword: 'type',
                                    params: { type: 'string' },
                                    message: 'must be string',
                                  },
                                ];
                                return false;
                              }
                              var valid3 = _errs10 === errors;
                            } else {
                              var valid3 = true;
                            }
                            if (valid3) {
                              if (data1.actor !== undefined) {
                                const _errs12 = errors;
                                if (typeof data1.actor !== 'string') {
                                  validate47.errors = [
                                    {
                                      instancePath: instancePath + '/entries/' + i0 + '/actor',
                                      schemaPath: '#/$defs/entry/properties/actor/type',
                                      keyword: 'type',
                                      params: { type: 'string' },
                                      message: 'must be string',
                                    },
                                  ];
                                  return false;
                                }
                                var valid3 = _errs12 === errors;
                              } else {
                                var valid3 = true;
                              }
                              if (valid3) {
                                if (data1.robot_id !== undefined) {
                                  let data5 = data1.robot_id;
                                  const _errs14 = errors;
                                  if (typeof data5 !== 'string' && data5 !== null) {
                                    validate47.errors = [
                                      {
                                        instancePath: instancePath + '/entries/' + i0 + '/robot_id',
                                        schemaPath: '#/$defs/entry/properties/robot_id/type',
                                        keyword: 'type',
                                        params: { type: schema59.properties.robot_id.type },
                                        message: 'must be string,null',
                                      },
                                    ];
                                    return false;
                                  }
                                  var valid3 = _errs14 === errors;
                                } else {
                                  var valid3 = true;
                                }
                                if (valid3) {
                                  if (data1.ref !== undefined) {
                                    let data6 = data1.ref;
                                    const _errs16 = errors;
                                    if (typeof data6 !== 'string' && data6 !== null) {
                                      validate47.errors = [
                                        {
                                          instancePath: instancePath + '/entries/' + i0 + '/ref',
                                          schemaPath: '#/$defs/entry/properties/ref/type',
                                          keyword: 'type',
                                          params: { type: schema59.properties.ref.type },
                                          message: 'must be string,null',
                                        },
                                      ];
                                      return false;
                                    }
                                    var valid3 = _errs16 === errors;
                                  } else {
                                    var valid3 = true;
                                  }
                                  if (valid3) {
                                    if (data1.summary !== undefined) {
                                      const _errs18 = errors;
                                      if (typeof data1.summary !== 'string') {
                                        validate47.errors = [
                                          {
                                            instancePath:
                                              instancePath + '/entries/' + i0 + '/summary',
                                            schemaPath: '#/$defs/entry/properties/summary/type',
                                            keyword: 'type',
                                            params: { type: 'string' },
                                            message: 'must be string',
                                          },
                                        ];
                                        return false;
                                      }
                                      var valid3 = _errs18 === errors;
                                    } else {
                                      var valid3 = true;
                                    }
                                  }
                                }
                              }
                            }
                          }
                        }
                      }
                    } else {
                      validate47.errors = [
                        {
                          instancePath: instancePath + '/entries/' + i0,
                          schemaPath: '#/$defs/entry/type',
                          keyword: 'type',
                          params: { type: 'object' },
                          message: 'must be object',
                        },
                      ];
                      return false;
                    }
                  }
                  var valid1 = _errs4 === errors;
                  if (!valid1) {
                    break;
                  }
                }
              } else {
                validate47.errors = [
                  {
                    instancePath: instancePath + '/entries',
                    schemaPath: '#/properties/entries/type',
                    keyword: 'type',
                    params: { type: 'array' },
                    message: 'must be array',
                  },
                ];
                return false;
              }
            }
          }
        }
      }
    } else {
      validate47.errors = [
        {
          instancePath,
          schemaPath: '#/type',
          keyword: 'type',
          params: { type: 'object' },
          message: 'must be object',
        },
      ];
      return false;
    }
  }
  validate47.errors = vErrors;
  return errors === 0;
}
validate47.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const isReplay = validate48;
const schema60 = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: 'https://rfcc.local/schemas/replay.schema.json',
  title: 'Replay',
  description:
    "GET /api/replay?from=&to= (Unix ms, at most 30 minutes). Everything needed to replay the floor: each robot's 1 Hz samples as parallel arrays (x[i], y[i], theta[i] and soc[i] belong to t[i]), its state and task as a list of changes, and event markers for the timeline. A robot with no sample for 5 s was offline, as in the live view.",
  type: 'object',
  additionalProperties: false,
  required: ['from', 'to', 'robots', 'markers'],
  properties: {
    from: { type: 'integer' },
    to: { type: 'integer' },
    robots: { type: 'array', items: { $ref: '#/$defs/track' } },
    markers: { description: 'Oldest first', type: 'array', items: { $ref: '#/$defs/marker' } },
  },
  $defs: {
    track: {
      title: 'ReplayTrack',
      type: 'object',
      additionalProperties: false,
      required: ['robot_id', 'model', 't', 'x', 'y', 'theta', 'soc', 'changes'],
      properties: {
        robot_id: { type: 'string' },
        model: { enum: ['AMR', 'HUM'] },
        t: {
          description: "Sample times, Unix ms (the robot's own clock), ascending",
          type: 'array',
          items: { type: 'integer' },
        },
        x: { type: 'array', items: { type: 'number' } },
        y: { type: 'array', items: { type: 'number' } },
        theta: { type: 'array', items: { type: 'number' } },
        soc: { type: 'array', items: { type: 'number' } },
        changes: {
          description:
            'State and task from each time they changed (the first entry is the first sample)',
          type: 'array',
          items: {
            title: 'ReplayChange',
            type: 'object',
            additionalProperties: false,
            required: ['t', 'state', 'task_id'],
            properties: {
              t: { type: 'integer' },
              state: {
                enum: ['IDLE', 'NAVIGATING', 'WORKING', 'CHARGING', 'PAUSED', 'FAULT', 'ESTOP'],
              },
              task_id: { type: ['string', 'null'] },
            },
          },
        },
      },
    },
    marker: {
      title: 'ReplayMarker',
      type: 'object',
      additionalProperties: false,
      required: ['time', 'kind', 'severity', 'rule', 'robot_id', 'ref', 'label'],
      properties: {
        time: { type: 'integer' },
        kind: {
          description:
            'alarm: raised, or escalated to red. fault: injected from the demo controls. operator: something a person did (acknowledge, command, assign, cancel, pause dispatch).',
          enum: ['alarm', 'fault', 'operator'],
        },
        severity: { description: 'For alarms', enum: ['yellow', 'red', null] },
        rule: { description: 'For alarms', type: ['string', 'null'] },
        robot_id: { type: ['string', 'null'] },
        ref: { description: 'Alarm, incident, command or task id', type: ['string', 'null'] },
        label: { type: 'string' },
      },
    },
  },
};
const schema61 = {
  title: 'ReplayTrack',
  type: 'object',
  additionalProperties: false,
  required: ['robot_id', 'model', 't', 'x', 'y', 'theta', 'soc', 'changes'],
  properties: {
    robot_id: { type: 'string' },
    model: { enum: ['AMR', 'HUM'] },
    t: {
      description: "Sample times, Unix ms (the robot's own clock), ascending",
      type: 'array',
      items: { type: 'integer' },
    },
    x: { type: 'array', items: { type: 'number' } },
    y: { type: 'array', items: { type: 'number' } },
    theta: { type: 'array', items: { type: 'number' } },
    soc: { type: 'array', items: { type: 'number' } },
    changes: {
      description:
        'State and task from each time they changed (the first entry is the first sample)',
      type: 'array',
      items: {
        title: 'ReplayChange',
        type: 'object',
        additionalProperties: false,
        required: ['t', 'state', 'task_id'],
        properties: {
          t: { type: 'integer' },
          state: {
            enum: ['IDLE', 'NAVIGATING', 'WORKING', 'CHARGING', 'PAUSED', 'FAULT', 'ESTOP'],
          },
          task_id: { type: ['string', 'null'] },
        },
      },
    },
  },
};
const schema62 = {
  title: 'ReplayMarker',
  type: 'object',
  additionalProperties: false,
  required: ['time', 'kind', 'severity', 'rule', 'robot_id', 'ref', 'label'],
  properties: {
    time: { type: 'integer' },
    kind: {
      description:
        'alarm: raised, or escalated to red. fault: injected from the demo controls. operator: something a person did (acknowledge, command, assign, cancel, pause dispatch).',
      enum: ['alarm', 'fault', 'operator'],
    },
    severity: { description: 'For alarms', enum: ['yellow', 'red', null] },
    rule: { description: 'For alarms', type: ['string', 'null'] },
    robot_id: { type: ['string', 'null'] },
    ref: { description: 'Alarm, incident, command or task id', type: ['string', 'null'] },
    label: { type: 'string' },
  },
};
function validate48(
  data,
  { instancePath = '', parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="https://rfcc.local/schemas/replay.schema.json" */ let vErrors = null;
  let errors = 0;
  const evaluated0 = validate48.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (errors === 0) {
    if (data && typeof data == 'object' && !Array.isArray(data)) {
      let missing0;
      if (
        (data.from === undefined && (missing0 = 'from')) ||
        (data.to === undefined && (missing0 = 'to')) ||
        (data.robots === undefined && (missing0 = 'robots')) ||
        (data.markers === undefined && (missing0 = 'markers'))
      ) {
        validate48.errors = [
          {
            instancePath,
            schemaPath: '#/required',
            keyword: 'required',
            params: { missingProperty: missing0 },
            message: "must have required property '" + missing0 + "'",
          },
        ];
        return false;
      } else {
        const _errs1 = errors;
        for (const key0 in data) {
          if (!(key0 === 'from' || key0 === 'to' || key0 === 'robots' || key0 === 'markers')) {
            validate48.errors = [
              {
                instancePath,
                schemaPath: '#/additionalProperties',
                keyword: 'additionalProperties',
                params: { additionalProperty: key0 },
                message: 'must NOT have additional properties',
              },
            ];
            return false;
            break;
          }
        }
        if (_errs1 === errors) {
          if (data.from !== undefined) {
            let data0 = data.from;
            const _errs2 = errors;
            if (!(typeof data0 == 'number' && !(data0 % 1) && !isNaN(data0) && isFinite(data0))) {
              validate48.errors = [
                {
                  instancePath: instancePath + '/from',
                  schemaPath: '#/properties/from/type',
                  keyword: 'type',
                  params: { type: 'integer' },
                  message: 'must be integer',
                },
              ];
              return false;
            }
            var valid0 = _errs2 === errors;
          } else {
            var valid0 = true;
          }
          if (valid0) {
            if (data.to !== undefined) {
              let data1 = data.to;
              const _errs4 = errors;
              if (!(typeof data1 == 'number' && !(data1 % 1) && !isNaN(data1) && isFinite(data1))) {
                validate48.errors = [
                  {
                    instancePath: instancePath + '/to',
                    schemaPath: '#/properties/to/type',
                    keyword: 'type',
                    params: { type: 'integer' },
                    message: 'must be integer',
                  },
                ];
                return false;
              }
              var valid0 = _errs4 === errors;
            } else {
              var valid0 = true;
            }
            if (valid0) {
              if (data.robots !== undefined) {
                let data2 = data.robots;
                const _errs6 = errors;
                if (errors === _errs6) {
                  if (Array.isArray(data2)) {
                    var valid1 = true;
                    const len0 = data2.length;
                    for (let i0 = 0; i0 < len0; i0++) {
                      let data3 = data2[i0];
                      const _errs8 = errors;
                      const _errs9 = errors;
                      if (errors === _errs9) {
                        if (data3 && typeof data3 == 'object' && !Array.isArray(data3)) {
                          let missing1;
                          if (
                            (data3.robot_id === undefined && (missing1 = 'robot_id')) ||
                            (data3.model === undefined && (missing1 = 'model')) ||
                            (data3.t === undefined && (missing1 = 't')) ||
                            (data3.x === undefined && (missing1 = 'x')) ||
                            (data3.y === undefined && (missing1 = 'y')) ||
                            (data3.theta === undefined && (missing1 = 'theta')) ||
                            (data3.soc === undefined && (missing1 = 'soc')) ||
                            (data3.changes === undefined && (missing1 = 'changes'))
                          ) {
                            validate48.errors = [
                              {
                                instancePath: instancePath + '/robots/' + i0,
                                schemaPath: '#/$defs/track/required',
                                keyword: 'required',
                                params: { missingProperty: missing1 },
                                message: "must have required property '" + missing1 + "'",
                              },
                            ];
                            return false;
                          } else {
                            const _errs11 = errors;
                            for (const key1 in data3) {
                              if (!(
                                key1 === 'robot_id' ||
                                key1 === 'model' ||
                                key1 === 't' ||
                                key1 === 'x' ||
                                key1 === 'y' ||
                                key1 === 'theta' ||
                                key1 === 'soc' ||
                                key1 === 'changes'
                              )) {
                                validate48.errors = [
                                  {
                                    instancePath: instancePath + '/robots/' + i0,
                                    schemaPath: '#/$defs/track/additionalProperties',
                                    keyword: 'additionalProperties',
                                    params: { additionalProperty: key1 },
                                    message: 'must NOT have additional properties',
                                  },
                                ];
                                return false;
                                break;
                              }
                            }
                            if (_errs11 === errors) {
                              if (data3.robot_id !== undefined) {
                                const _errs12 = errors;
                                if (typeof data3.robot_id !== 'string') {
                                  validate48.errors = [
                                    {
                                      instancePath: instancePath + '/robots/' + i0 + '/robot_id',
                                      schemaPath: '#/$defs/track/properties/robot_id/type',
                                      keyword: 'type',
                                      params: { type: 'string' },
                                      message: 'must be string',
                                    },
                                  ];
                                  return false;
                                }
                                var valid3 = _errs12 === errors;
                              } else {
                                var valid3 = true;
                              }
                              if (valid3) {
                                if (data3.model !== undefined) {
                                  let data5 = data3.model;
                                  const _errs14 = errors;
                                  if (!(data5 === 'AMR' || data5 === 'HUM')) {
                                    validate48.errors = [
                                      {
                                        instancePath: instancePath + '/robots/' + i0 + '/model',
                                        schemaPath: '#/$defs/track/properties/model/enum',
                                        keyword: 'enum',
                                        params: { allowedValues: schema61.properties.model.enum },
                                        message: 'must be equal to one of the allowed values',
                                      },
                                    ];
                                    return false;
                                  }
                                  var valid3 = _errs14 === errors;
                                } else {
                                  var valid3 = true;
                                }
                                if (valid3) {
                                  if (data3.t !== undefined) {
                                    let data6 = data3.t;
                                    const _errs15 = errors;
                                    if (errors === _errs15) {
                                      if (Array.isArray(data6)) {
                                        var valid4 = true;
                                        const len1 = data6.length;
                                        for (let i1 = 0; i1 < len1; i1++) {
                                          let data7 = data6[i1];
                                          const _errs17 = errors;
                                          if (!(
                                            typeof data7 == 'number' &&
                                            !(data7 % 1) &&
                                            !isNaN(data7) &&
                                            isFinite(data7)
                                          )) {
                                            validate48.errors = [
                                              {
                                                instancePath:
                                                  instancePath + '/robots/' + i0 + '/t/' + i1,
                                                schemaPath: '#/$defs/track/properties/t/items/type',
                                                keyword: 'type',
                                                params: { type: 'integer' },
                                                message: 'must be integer',
                                              },
                                            ];
                                            return false;
                                          }
                                          var valid4 = _errs17 === errors;
                                          if (!valid4) {
                                            break;
                                          }
                                        }
                                      } else {
                                        validate48.errors = [
                                          {
                                            instancePath: instancePath + '/robots/' + i0 + '/t',
                                            schemaPath: '#/$defs/track/properties/t/type',
                                            keyword: 'type',
                                            params: { type: 'array' },
                                            message: 'must be array',
                                          },
                                        ];
                                        return false;
                                      }
                                    }
                                    var valid3 = _errs15 === errors;
                                  } else {
                                    var valid3 = true;
                                  }
                                  if (valid3) {
                                    if (data3.x !== undefined) {
                                      let data8 = data3.x;
                                      const _errs19 = errors;
                                      if (errors === _errs19) {
                                        if (Array.isArray(data8)) {
                                          var valid5 = true;
                                          const len2 = data8.length;
                                          for (let i2 = 0; i2 < len2; i2++) {
                                            let data9 = data8[i2];
                                            const _errs21 = errors;
                                            if (!(typeof data9 == 'number' && isFinite(data9))) {
                                              validate48.errors = [
                                                {
                                                  instancePath:
                                                    instancePath + '/robots/' + i0 + '/x/' + i2,
                                                  schemaPath:
                                                    '#/$defs/track/properties/x/items/type',
                                                  keyword: 'type',
                                                  params: { type: 'number' },
                                                  message: 'must be number',
                                                },
                                              ];
                                              return false;
                                            }
                                            var valid5 = _errs21 === errors;
                                            if (!valid5) {
                                              break;
                                            }
                                          }
                                        } else {
                                          validate48.errors = [
                                            {
                                              instancePath: instancePath + '/robots/' + i0 + '/x',
                                              schemaPath: '#/$defs/track/properties/x/type',
                                              keyword: 'type',
                                              params: { type: 'array' },
                                              message: 'must be array',
                                            },
                                          ];
                                          return false;
                                        }
                                      }
                                      var valid3 = _errs19 === errors;
                                    } else {
                                      var valid3 = true;
                                    }
                                    if (valid3) {
                                      if (data3.y !== undefined) {
                                        let data10 = data3.y;
                                        const _errs23 = errors;
                                        if (errors === _errs23) {
                                          if (Array.isArray(data10)) {
                                            var valid6 = true;
                                            const len3 = data10.length;
                                            for (let i3 = 0; i3 < len3; i3++) {
                                              let data11 = data10[i3];
                                              const _errs25 = errors;
                                              if (!(
                                                typeof data11 == 'number' && isFinite(data11)
                                              )) {
                                                validate48.errors = [
                                                  {
                                                    instancePath:
                                                      instancePath + '/robots/' + i0 + '/y/' + i3,
                                                    schemaPath:
                                                      '#/$defs/track/properties/y/items/type',
                                                    keyword: 'type',
                                                    params: { type: 'number' },
                                                    message: 'must be number',
                                                  },
                                                ];
                                                return false;
                                              }
                                              var valid6 = _errs25 === errors;
                                              if (!valid6) {
                                                break;
                                              }
                                            }
                                          } else {
                                            validate48.errors = [
                                              {
                                                instancePath: instancePath + '/robots/' + i0 + '/y',
                                                schemaPath: '#/$defs/track/properties/y/type',
                                                keyword: 'type',
                                                params: { type: 'array' },
                                                message: 'must be array',
                                              },
                                            ];
                                            return false;
                                          }
                                        }
                                        var valid3 = _errs23 === errors;
                                      } else {
                                        var valid3 = true;
                                      }
                                      if (valid3) {
                                        if (data3.theta !== undefined) {
                                          let data12 = data3.theta;
                                          const _errs27 = errors;
                                          if (errors === _errs27) {
                                            if (Array.isArray(data12)) {
                                              var valid7 = true;
                                              const len4 = data12.length;
                                              for (let i4 = 0; i4 < len4; i4++) {
                                                let data13 = data12[i4];
                                                const _errs29 = errors;
                                                if (!(
                                                  typeof data13 == 'number' && isFinite(data13)
                                                )) {
                                                  validate48.errors = [
                                                    {
                                                      instancePath:
                                                        instancePath +
                                                        '/robots/' +
                                                        i0 +
                                                        '/theta/' +
                                                        i4,
                                                      schemaPath:
                                                        '#/$defs/track/properties/theta/items/type',
                                                      keyword: 'type',
                                                      params: { type: 'number' },
                                                      message: 'must be number',
                                                    },
                                                  ];
                                                  return false;
                                                }
                                                var valid7 = _errs29 === errors;
                                                if (!valid7) {
                                                  break;
                                                }
                                              }
                                            } else {
                                              validate48.errors = [
                                                {
                                                  instancePath:
                                                    instancePath + '/robots/' + i0 + '/theta',
                                                  schemaPath: '#/$defs/track/properties/theta/type',
                                                  keyword: 'type',
                                                  params: { type: 'array' },
                                                  message: 'must be array',
                                                },
                                              ];
                                              return false;
                                            }
                                          }
                                          var valid3 = _errs27 === errors;
                                        } else {
                                          var valid3 = true;
                                        }
                                        if (valid3) {
                                          if (data3.soc !== undefined) {
                                            let data14 = data3.soc;
                                            const _errs31 = errors;
                                            if (errors === _errs31) {
                                              if (Array.isArray(data14)) {
                                                var valid8 = true;
                                                const len5 = data14.length;
                                                for (let i5 = 0; i5 < len5; i5++) {
                                                  let data15 = data14[i5];
                                                  const _errs33 = errors;
                                                  if (!(
                                                    typeof data15 == 'number' && isFinite(data15)
                                                  )) {
                                                    validate48.errors = [
                                                      {
                                                        instancePath:
                                                          instancePath +
                                                          '/robots/' +
                                                          i0 +
                                                          '/soc/' +
                                                          i5,
                                                        schemaPath:
                                                          '#/$defs/track/properties/soc/items/type',
                                                        keyword: 'type',
                                                        params: { type: 'number' },
                                                        message: 'must be number',
                                                      },
                                                    ];
                                                    return false;
                                                  }
                                                  var valid8 = _errs33 === errors;
                                                  if (!valid8) {
                                                    break;
                                                  }
                                                }
                                              } else {
                                                validate48.errors = [
                                                  {
                                                    instancePath:
                                                      instancePath + '/robots/' + i0 + '/soc',
                                                    schemaPath: '#/$defs/track/properties/soc/type',
                                                    keyword: 'type',
                                                    params: { type: 'array' },
                                                    message: 'must be array',
                                                  },
                                                ];
                                                return false;
                                              }
                                            }
                                            var valid3 = _errs31 === errors;
                                          } else {
                                            var valid3 = true;
                                          }
                                          if (valid3) {
                                            if (data3.changes !== undefined) {
                                              let data16 = data3.changes;
                                              const _errs35 = errors;
                                              if (errors === _errs35) {
                                                if (Array.isArray(data16)) {
                                                  var valid9 = true;
                                                  const len6 = data16.length;
                                                  for (let i6 = 0; i6 < len6; i6++) {
                                                    let data17 = data16[i6];
                                                    const _errs37 = errors;
                                                    if (errors === _errs37) {
                                                      if (
                                                        data17 &&
                                                        typeof data17 == 'object' &&
                                                        !Array.isArray(data17)
                                                      ) {
                                                        let missing2;
                                                        if (
                                                          (data17.t === undefined &&
                                                            (missing2 = 't')) ||
                                                          (data17.state === undefined &&
                                                            (missing2 = 'state')) ||
                                                          (data17.task_id === undefined &&
                                                            (missing2 = 'task_id'))
                                                        ) {
                                                          validate48.errors = [
                                                            {
                                                              instancePath:
                                                                instancePath +
                                                                '/robots/' +
                                                                i0 +
                                                                '/changes/' +
                                                                i6,
                                                              schemaPath:
                                                                '#/$defs/track/properties/changes/items/required',
                                                              keyword: 'required',
                                                              params: { missingProperty: missing2 },
                                                              message:
                                                                "must have required property '" +
                                                                missing2 +
                                                                "'",
                                                            },
                                                          ];
                                                          return false;
                                                        } else {
                                                          const _errs39 = errors;
                                                          for (const key2 in data17) {
                                                            if (!(
                                                              key2 === 't' ||
                                                              key2 === 'state' ||
                                                              key2 === 'task_id'
                                                            )) {
                                                              validate48.errors = [
                                                                {
                                                                  instancePath:
                                                                    instancePath +
                                                                    '/robots/' +
                                                                    i0 +
                                                                    '/changes/' +
                                                                    i6,
                                                                  schemaPath:
                                                                    '#/$defs/track/properties/changes/items/additionalProperties',
                                                                  keyword: 'additionalProperties',
                                                                  params: {
                                                                    additionalProperty: key2,
                                                                  },
                                                                  message:
                                                                    'must NOT have additional properties',
                                                                },
                                                              ];
                                                              return false;
                                                              break;
                                                            }
                                                          }
                                                          if (_errs39 === errors) {
                                                            if (data17.t !== undefined) {
                                                              let data18 = data17.t;
                                                              const _errs40 = errors;
                                                              if (!(
                                                                typeof data18 == 'number' &&
                                                                !(data18 % 1) &&
                                                                !isNaN(data18) &&
                                                                isFinite(data18)
                                                              )) {
                                                                validate48.errors = [
                                                                  {
                                                                    instancePath:
                                                                      instancePath +
                                                                      '/robots/' +
                                                                      i0 +
                                                                      '/changes/' +
                                                                      i6 +
                                                                      '/t',
                                                                    schemaPath:
                                                                      '#/$defs/track/properties/changes/items/properties/t/type',
                                                                    keyword: 'type',
                                                                    params: { type: 'integer' },
                                                                    message: 'must be integer',
                                                                  },
                                                                ];
                                                                return false;
                                                              }
                                                              var valid10 = _errs40 === errors;
                                                            } else {
                                                              var valid10 = true;
                                                            }
                                                            if (valid10) {
                                                              if (data17.state !== undefined) {
                                                                let data19 = data17.state;
                                                                const _errs42 = errors;
                                                                if (!(
                                                                  data19 === 'IDLE' ||
                                                                  data19 === 'NAVIGATING' ||
                                                                  data19 === 'WORKING' ||
                                                                  data19 === 'CHARGING' ||
                                                                  data19 === 'PAUSED' ||
                                                                  data19 === 'FAULT' ||
                                                                  data19 === 'ESTOP'
                                                                )) {
                                                                  validate48.errors = [
                                                                    {
                                                                      instancePath:
                                                                        instancePath +
                                                                        '/robots/' +
                                                                        i0 +
                                                                        '/changes/' +
                                                                        i6 +
                                                                        '/state',
                                                                      schemaPath:
                                                                        '#/$defs/track/properties/changes/items/properties/state/enum',
                                                                      keyword: 'enum',
                                                                      params: {
                                                                        allowedValues:
                                                                          schema61.properties
                                                                            .changes.items
                                                                            .properties.state.enum,
                                                                      },
                                                                      message:
                                                                        'must be equal to one of the allowed values',
                                                                    },
                                                                  ];
                                                                  return false;
                                                                }
                                                                var valid10 = _errs42 === errors;
                                                              } else {
                                                                var valid10 = true;
                                                              }
                                                              if (valid10) {
                                                                if (data17.task_id !== undefined) {
                                                                  let data20 = data17.task_id;
                                                                  const _errs43 = errors;
                                                                  if (
                                                                    typeof data20 !== 'string' &&
                                                                    data20 !== null
                                                                  ) {
                                                                    validate48.errors = [
                                                                      {
                                                                        instancePath:
                                                                          instancePath +
                                                                          '/robots/' +
                                                                          i0 +
                                                                          '/changes/' +
                                                                          i6 +
                                                                          '/task_id',
                                                                        schemaPath:
                                                                          '#/$defs/track/properties/changes/items/properties/task_id/type',
                                                                        keyword: 'type',
                                                                        params: {
                                                                          type: schema61.properties
                                                                            .changes.items
                                                                            .properties.task_id
                                                                            .type,
                                                                        },
                                                                        message:
                                                                          'must be string,null',
                                                                      },
                                                                    ];
                                                                    return false;
                                                                  }
                                                                  var valid10 = _errs43 === errors;
                                                                } else {
                                                                  var valid10 = true;
                                                                }
                                                              }
                                                            }
                                                          }
                                                        }
                                                      } else {
                                                        validate48.errors = [
                                                          {
                                                            instancePath:
                                                              instancePath +
                                                              '/robots/' +
                                                              i0 +
                                                              '/changes/' +
                                                              i6,
                                                            schemaPath:
                                                              '#/$defs/track/properties/changes/items/type',
                                                            keyword: 'type',
                                                            params: { type: 'object' },
                                                            message: 'must be object',
                                                          },
                                                        ];
                                                        return false;
                                                      }
                                                    }
                                                    var valid9 = _errs37 === errors;
                                                    if (!valid9) {
                                                      break;
                                                    }
                                                  }
                                                } else {
                                                  validate48.errors = [
                                                    {
                                                      instancePath:
                                                        instancePath + '/robots/' + i0 + '/changes',
                                                      schemaPath:
                                                        '#/$defs/track/properties/changes/type',
                                                      keyword: 'type',
                                                      params: { type: 'array' },
                                                      message: 'must be array',
                                                    },
                                                  ];
                                                  return false;
                                                }
                                              }
                                              var valid3 = _errs35 === errors;
                                            } else {
                                              var valid3 = true;
                                            }
                                          }
                                        }
                                      }
                                    }
                                  }
                                }
                              }
                            }
                          }
                        } else {
                          validate48.errors = [
                            {
                              instancePath: instancePath + '/robots/' + i0,
                              schemaPath: '#/$defs/track/type',
                              keyword: 'type',
                              params: { type: 'object' },
                              message: 'must be object',
                            },
                          ];
                          return false;
                        }
                      }
                      var valid1 = _errs8 === errors;
                      if (!valid1) {
                        break;
                      }
                    }
                  } else {
                    validate48.errors = [
                      {
                        instancePath: instancePath + '/robots',
                        schemaPath: '#/properties/robots/type',
                        keyword: 'type',
                        params: { type: 'array' },
                        message: 'must be array',
                      },
                    ];
                    return false;
                  }
                }
                var valid0 = _errs6 === errors;
              } else {
                var valid0 = true;
              }
              if (valid0) {
                if (data.markers !== undefined) {
                  let data21 = data.markers;
                  const _errs45 = errors;
                  if (errors === _errs45) {
                    if (Array.isArray(data21)) {
                      var valid11 = true;
                      const len7 = data21.length;
                      for (let i7 = 0; i7 < len7; i7++) {
                        let data22 = data21[i7];
                        const _errs47 = errors;
                        const _errs48 = errors;
                        if (errors === _errs48) {
                          if (data22 && typeof data22 == 'object' && !Array.isArray(data22)) {
                            let missing3;
                            if (
                              (data22.time === undefined && (missing3 = 'time')) ||
                              (data22.kind === undefined && (missing3 = 'kind')) ||
                              (data22.severity === undefined && (missing3 = 'severity')) ||
                              (data22.rule === undefined && (missing3 = 'rule')) ||
                              (data22.robot_id === undefined && (missing3 = 'robot_id')) ||
                              (data22.ref === undefined && (missing3 = 'ref')) ||
                              (data22.label === undefined && (missing3 = 'label'))
                            ) {
                              validate48.errors = [
                                {
                                  instancePath: instancePath + '/markers/' + i7,
                                  schemaPath: '#/$defs/marker/required',
                                  keyword: 'required',
                                  params: { missingProperty: missing3 },
                                  message: "must have required property '" + missing3 + "'",
                                },
                              ];
                              return false;
                            } else {
                              const _errs50 = errors;
                              for (const key3 in data22) {
                                if (!(
                                  key3 === 'time' ||
                                  key3 === 'kind' ||
                                  key3 === 'severity' ||
                                  key3 === 'rule' ||
                                  key3 === 'robot_id' ||
                                  key3 === 'ref' ||
                                  key3 === 'label'
                                )) {
                                  validate48.errors = [
                                    {
                                      instancePath: instancePath + '/markers/' + i7,
                                      schemaPath: '#/$defs/marker/additionalProperties',
                                      keyword: 'additionalProperties',
                                      params: { additionalProperty: key3 },
                                      message: 'must NOT have additional properties',
                                    },
                                  ];
                                  return false;
                                  break;
                                }
                              }
                              if (_errs50 === errors) {
                                if (data22.time !== undefined) {
                                  let data23 = data22.time;
                                  const _errs51 = errors;
                                  if (!(
                                    typeof data23 == 'number' &&
                                    !(data23 % 1) &&
                                    !isNaN(data23) &&
                                    isFinite(data23)
                                  )) {
                                    validate48.errors = [
                                      {
                                        instancePath: instancePath + '/markers/' + i7 + '/time',
                                        schemaPath: '#/$defs/marker/properties/time/type',
                                        keyword: 'type',
                                        params: { type: 'integer' },
                                        message: 'must be integer',
                                      },
                                    ];
                                    return false;
                                  }
                                  var valid13 = _errs51 === errors;
                                } else {
                                  var valid13 = true;
                                }
                                if (valid13) {
                                  if (data22.kind !== undefined) {
                                    let data24 = data22.kind;
                                    const _errs53 = errors;
                                    if (!(
                                      data24 === 'alarm' ||
                                      data24 === 'fault' ||
                                      data24 === 'operator'
                                    )) {
                                      validate48.errors = [
                                        {
                                          instancePath: instancePath + '/markers/' + i7 + '/kind',
                                          schemaPath: '#/$defs/marker/properties/kind/enum',
                                          keyword: 'enum',
                                          params: { allowedValues: schema62.properties.kind.enum },
                                          message: 'must be equal to one of the allowed values',
                                        },
                                      ];
                                      return false;
                                    }
                                    var valid13 = _errs53 === errors;
                                  } else {
                                    var valid13 = true;
                                  }
                                  if (valid13) {
                                    if (data22.severity !== undefined) {
                                      let data25 = data22.severity;
                                      const _errs54 = errors;
                                      if (!(
                                        data25 === 'yellow' ||
                                        data25 === 'red' ||
                                        data25 === null
                                      )) {
                                        validate48.errors = [
                                          {
                                            instancePath:
                                              instancePath + '/markers/' + i7 + '/severity',
                                            schemaPath: '#/$defs/marker/properties/severity/enum',
                                            keyword: 'enum',
                                            params: {
                                              allowedValues: schema62.properties.severity.enum,
                                            },
                                            message: 'must be equal to one of the allowed values',
                                          },
                                        ];
                                        return false;
                                      }
                                      var valid13 = _errs54 === errors;
                                    } else {
                                      var valid13 = true;
                                    }
                                    if (valid13) {
                                      if (data22.rule !== undefined) {
                                        let data26 = data22.rule;
                                        const _errs55 = errors;
                                        if (typeof data26 !== 'string' && data26 !== null) {
                                          validate48.errors = [
                                            {
                                              instancePath:
                                                instancePath + '/markers/' + i7 + '/rule',
                                              schemaPath: '#/$defs/marker/properties/rule/type',
                                              keyword: 'type',
                                              params: { type: schema62.properties.rule.type },
                                              message: 'must be string,null',
                                            },
                                          ];
                                          return false;
                                        }
                                        var valid13 = _errs55 === errors;
                                      } else {
                                        var valid13 = true;
                                      }
                                      if (valid13) {
                                        if (data22.robot_id !== undefined) {
                                          let data27 = data22.robot_id;
                                          const _errs57 = errors;
                                          if (typeof data27 !== 'string' && data27 !== null) {
                                            validate48.errors = [
                                              {
                                                instancePath:
                                                  instancePath + '/markers/' + i7 + '/robot_id',
                                                schemaPath:
                                                  '#/$defs/marker/properties/robot_id/type',
                                                keyword: 'type',
                                                params: { type: schema62.properties.robot_id.type },
                                                message: 'must be string,null',
                                              },
                                            ];
                                            return false;
                                          }
                                          var valid13 = _errs57 === errors;
                                        } else {
                                          var valid13 = true;
                                        }
                                        if (valid13) {
                                          if (data22.ref !== undefined) {
                                            let data28 = data22.ref;
                                            const _errs59 = errors;
                                            if (typeof data28 !== 'string' && data28 !== null) {
                                              validate48.errors = [
                                                {
                                                  instancePath:
                                                    instancePath + '/markers/' + i7 + '/ref',
                                                  schemaPath: '#/$defs/marker/properties/ref/type',
                                                  keyword: 'type',
                                                  params: { type: schema62.properties.ref.type },
                                                  message: 'must be string,null',
                                                },
                                              ];
                                              return false;
                                            }
                                            var valid13 = _errs59 === errors;
                                          } else {
                                            var valid13 = true;
                                          }
                                          if (valid13) {
                                            if (data22.label !== undefined) {
                                              const _errs61 = errors;
                                              if (typeof data22.label !== 'string') {
                                                validate48.errors = [
                                                  {
                                                    instancePath:
                                                      instancePath + '/markers/' + i7 + '/label',
                                                    schemaPath:
                                                      '#/$defs/marker/properties/label/type',
                                                    keyword: 'type',
                                                    params: { type: 'string' },
                                                    message: 'must be string',
                                                  },
                                                ];
                                                return false;
                                              }
                                              var valid13 = _errs61 === errors;
                                            } else {
                                              var valid13 = true;
                                            }
                                          }
                                        }
                                      }
                                    }
                                  }
                                }
                              }
                            }
                          } else {
                            validate48.errors = [
                              {
                                instancePath: instancePath + '/markers/' + i7,
                                schemaPath: '#/$defs/marker/type',
                                keyword: 'type',
                                params: { type: 'object' },
                                message: 'must be object',
                              },
                            ];
                            return false;
                          }
                        }
                        var valid11 = _errs47 === errors;
                        if (!valid11) {
                          break;
                        }
                      }
                    } else {
                      validate48.errors = [
                        {
                          instancePath: instancePath + '/markers',
                          schemaPath: '#/properties/markers/type',
                          keyword: 'type',
                          params: { type: 'array' },
                          message: 'must be array',
                        },
                      ];
                      return false;
                    }
                  }
                  var valid0 = _errs45 === errors;
                } else {
                  var valid0 = true;
                }
              }
            }
          }
        }
      }
    } else {
      validate48.errors = [
        {
          instancePath,
          schemaPath: '#/type',
          keyword: 'type',
          params: { type: 'object' },
          message: 'must be object',
        },
      ];
      return false;
    }
  }
  validate48.errors = vErrors;
  return errors === 0;
}
validate48.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
