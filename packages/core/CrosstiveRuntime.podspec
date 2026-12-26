# The Swift runtime of modules implemented in Swift: the wire format and the
# helpers generated bridges use to cross the module's C ABI. React Native's
# autolinking installs it with the `crosstive` package.
Pod::Spec.new do |s|
  s.name = 'CrosstiveRuntime'
  s.version = '0.1.2'
  s.summary = 'Swift runtime for crosstive modules.'
  s.homepage = 'https://github.com/hyodotdev/crosstive'
  s.license = 'MIT'
  s.author = 'hyodotdev'
  s.source = { :git => 'https://github.com/hyodotdev/crosstive.git', :tag => "v#{s.version}" }
  s.platforms = { :ios => '15.1', :tvos => '15.1' }
  s.swift_version = '5.0'
  s.source_files = 'ios/Sources/CrosstiveRuntime/**/*.swift'
  # Module pods are static libraries that import this one.
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
