// The parts of Web Bluetooth that the module uses. TypeScript's own library has none.

export interface WebBluetooth extends EventTarget {
  getAvailability(): Promise<boolean>;
  requestDevice(options: {
    filters?: {services?: string[]; namePrefix?: string}[];
    acceptAllDevices?: boolean;
    optionalServices: string[];
  }): Promise<Device>;
}

export interface Device extends EventTarget {
  id: string;
  name?: string;
  gatt: {connect(): Promise<Server>; disconnect(): void};
}

export interface Server {
  getPrimaryServices(): Promise<{uuid: string; getCharacteristics(): Promise<Characteristic[]>}[]>;
}

export interface Characteristic extends EventTarget {
  uuid: string;
  value?: DataView;
  oncharacteristicvaluechanged: (() => void) | null;
  properties: {
    read: boolean;
    write: boolean;
    writeWithoutResponse: boolean;
    notify: boolean;
    indicate: boolean;
  };
  readValue(): Promise<DataView>;
  writeValueWithResponse(value: BufferSource): Promise<void>;
  writeValueWithoutResponse(value: BufferSource): Promise<void>;
  startNotifications(): Promise<unknown>;
  stopNotifications(): Promise<unknown>;
}
