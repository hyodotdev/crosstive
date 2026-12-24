import AVFoundation
import UIKit

extension CameraSide {
    static let allCases: [CameraSide] = [.back, .front, .external]

    /// The cameras of this side, the one to use first at the front: on the back the one that
    /// changes between all its lenses.
    var devices: [AVCaptureDevice] {
        var types: [AVCaptureDevice.DeviceType]
        let position: AVCaptureDevice.Position
        switch self {
        case .back:
            types = [
                .builtInTripleCamera, .builtInDualWideCamera, .builtInDualCamera,
                .builtInWideAngleCamera, .builtInUltraWideCamera, .builtInTelephotoCamera,
            ]
            position = .back
        case .front:
            types = [.builtInWideAngleCamera, .builtInUltraWideCamera]
            position = .front
        case .external:
            guard #available(iOS 17.0, *) else { return [] }
            types = [.external, .continuityCamera]
            position = .unspecified
        }
        return AVCaptureDevice.DiscoverySession(
            deviceTypes: types, mediaType: .video, position: position
        ).devices
    }
}

extension FlashMode {
    var mode: AVCaptureDevice.FlashMode {
        switch self {
        case .off: .off
        case .on: .on
        case .auto: .auto
        }
    }
}

extension VideoQuality {
    /// This size, then the smaller ones, for a camera that lacks it.
    var presets: [AVCaptureSession.Preset] {
        let all: [AVCaptureSession.Preset] = [
            .hd4K3840x2160, .hd1920x1080, .hd1280x720, .vga640x480,
        ]
        switch self {
        case .uhd: return all
        case .fhd: return Array(all.dropFirst())
        case .hd: return Array(all.dropFirst(2))
        case .sd: return Array(all.dropFirst(3))
        }
    }
}

extension AVCaptureDevice {
    static func camera(_ side: CameraSide, id: String?) -> AVCaptureDevice? {
        guard let id else { return side.devices.first }
        return CameraSide.allCases.flatMap(\.devices).first { $0.uniqueID == id }
    }

    /// The `videoZoomFactor` that looks like 1 to the user. A camera that starts at its ultra
    /// wide lens reaches the usual one at the first switch.
    var normalZoom: Double {
        guard constituentDevices.first?.deviceType == .builtInUltraWideCamera else { return 1 }
        return virtualDeviceSwitchOverVideoZoomFactors.first?.doubleValue ?? 1
    }

    var info: CameraInfo {
        CameraInfo(
            hasTorch: hasTorch,
            minZoom: minAvailableVideoZoomFactor / normalZoom,
            maxZoom: maxAvailableVideoZoomFactor / normalZoom)
    }
}

/// How to turn what the camera writes so that it is upright.
enum Turn: Sendable {
    /// Clockwise degrees, from iOS 17.
    case angle(CGFloat)
    /// The orientation of the interface, before.
    case interface(UIInterfaceOrientation)

    func apply(to connection: AVCaptureConnection) {
        switch self {
        case .angle(let angle):
            guard #available(iOS 17.0, *), connection.isVideoRotationAngleSupported(angle)
            else { return }
            connection.videoRotationAngle = angle
        case .interface(let interface):
            guard #unavailable(iOS 17.0) else { return }
            applyInterface(interface, to: connection)
        }
    }

    @available(iOS, deprecated: 17, message: "Use AVCaptureDevice.RotationCoordinator")
    private func applyInterface(
        _ interface: UIInterfaceOrientation, to connection: AVCaptureConnection
    ) {
        guard connection.isVideoOrientationSupported,
            let orientation = AVCaptureVideoOrientation(rawValue: interface.rawValue)
        else { return }
        connection.videoOrientation = orientation
    }
}
