// Explicit wire schemas also work in tsx watch mode, which omits decorator type metadata.
const coordinates = {
  lat: {type: 'number', minimum: -90, maximum: 90},
  lng: {type: 'number', minimum: -180, maximum: 180}
};
const name = {type: 'string', minLength: 1, maxLength: 80, pattern: '\\S', description: 'Trimmed before saving.'};
const id = {type: 'string', pattern: '^[A-Za-z0-9_-]{1,128}$'};
const revision = {type: 'string', pattern: '^[a-f0-9]{64}$'};
const timestamp = {type: 'integer', format: 'int64', description: 'Unix time in milliseconds.'};
const fix = {
  ...coordinates,
  accuracy: {type: 'number', minimum: 0, description: 'Horizontal accuracy in meters.'},
  at: timestamp
};
const location = {
  me: {type: 'integer', enum: [0, 1], description: 'Index of the authenticated device.'},
  now: {...timestamp, description: 'Server time in milliseconds since the Unix epoch.'},
  other: {
    type: 'object', nullable: true, required: Object.keys(fix), properties: fix,
    description: 'Latest partner fix, or null if absent or at least 60 seconds old.'
  }
};

const schemas = {
  NewPlace: {
    type: 'object', required: ['name','lat','lng'], properties: {name, ...coordinates}
  },
  Place: {
    type: 'object', required: ['id','name','lat','lng'], properties: {id, name, ...coordinates}
  },
  LocationUpdate: {
    type: 'object', required: ['lat','lng','accuracy'],
    properties: {
      ...fix,
      at: {...timestamp, description: 'Fix time in Unix milliseconds. Defaults to server time. Accepts up to 30 seconds old or 5 seconds ahead.'}
    }
  },
  Location: {type: 'object', required: Object.keys(location), properties: location},
  State: {
    type: 'object', required: [...Object.keys(location),'revision'],
    properties: {
      ...location, revision,
      places: {
        type: 'array', items: {$ref: '#/components/schemas/Place'},
        description: 'Omitted if the supplied revision matches the saved places.'
      }
    }
  }
};

function json(schema: keyof typeof schemas) {
  return {'application/json': {schema: {$ref: '#/components/schemas/'+schema}}};
}

const unauthorized = {401: {description: 'Missing or invalid device code.'}};
const unavailable = {503: {description: 'Saved places are unavailable.'}};

export const openApi = {
  openapi: '3.0.3',
  info: {
    title: 'Chitos Maps API', version: '1.0',
    description: 'Use Authorize with your device code. Requests run against this server and can change shared data.'
  },
  security: [{deviceCode: []}],
  components: {
    securitySchemes: {
      deviceCode: {type: 'http', scheme: 'bearer', description: 'Enter only the device code. Swagger adds the Bearer prefix.'}
    },
    schemas
  },
  paths: {
    '/api/state': {
      get: {
        operationId: 'getState', tags: ['Places'], summary: 'Get shared places and the latest partner location',
        parameters: [{
          in: 'query', name: 'revision', required: false, schema: revision,
          description: 'Send the last revision to omit unchanged places.'
        }],
        responses: {
          200: {description: 'Current state.', content: json('State')},
          400: {description: 'Invalid revision.'}, ...unauthorized, ...unavailable
        }
      }
    },
    '/api/places': {
      post: {
        operationId: 'addPlace', tags: ['Places'], summary: 'Save a place for both people',
        requestBody: {required: true, content: json('NewPlace')},
        responses: {
          201: {description: 'Place saved. Fetch state to get its ID.'},
          400: {description: 'Invalid coordinates or name.'}, ...unauthorized, ...unavailable
        }
      }
    },
    '/api/places/{id}': {
      delete: {
        operationId: 'deletePlace', tags: ['Places'], summary: 'Delete a shared place for both people',
        parameters: [{in: 'path', name: 'id', required: true, schema: id}],
        responses: {
          200: {description: 'Place deleted or already absent.'},
          400: {description: 'Invalid place ID.'}, ...unauthorized, ...unavailable
        }
      }
    },
    '/api/location': {
      get: {
        operationId: 'getLocation', tags: ['Location'], summary: 'Get the latest partner location',
        responses: {
          200: {description: 'Device identity, server time and partner location.', content: json('Location')},
          ...unauthorized
        }
      },
      post: {
        operationId: 'shareLocation', tags: ['Location'], summary: 'Share a position with your partner',
        description: 'Executing this request publishes the supplied coordinates. Only the latest fix is kept in memory.',
        requestBody: {required: true, content: json('LocationUpdate')},
        responses: {
          201: {description: 'Update processed. Older fixes cannot replace a newer position.'},
          400: {description: 'Invalid coordinates, accuracy or measurement time.'}, ...unauthorized
        }
      },
      delete: {
        operationId: 'clearLocation', tags: ['Location'], summary: 'Clear your last shared position',
        description: 'An active device can publish another position. Stop sharing on the device to prevent further updates.',
        responses: {200: {description: 'Shared position cleared.'}, ...unauthorized}
      }
    }
  }
};
