import Foundation

/// Account › Brand's writes (docs/api.md): a logo uploaded, and the kit signed. The kit is signed like a taf's removal:
/// the approval key signs `kiff.request.v1` over `PUT /v1/brand` and its exact body, behind Face ID or Touch ID, with tafs
/// cloud's prompt as the reason (`BrandCheck.prompt`). Only a check the phone rebuilt and tied to its form is signed.
extension AppModel {
    func uploadBrandLogo(_ data: Data) async throws -> TafsCloud.UploadedLogo {
        try await cloud.uploadBrandLogo(data)
    }

    func signBrand(_ check: TafsCloud.BrandCheck) async throws -> TafsCloud.Brand {
        try await cloud.putBrand(check) { [weak self] method, path, body in
            guard let self else { throw CancellationError() }
            return try await self.signDoorRequest(method: method, path: path, body: body, reason: check.prompt)
        }
    }
}
