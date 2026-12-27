//! Apple packaging, for iOS and tvOS: the module's SwiftPM manifest, its
//! podspec, and the class that hands the C++ module to React Native.

use std::fmt::Write;

use crosstive_ir::{Module, ModuleKind};

use super::targets;
use crate::abi::{native_name, prefix};
use crate::lang::Generate;
use crate::native::SwiftPackage;
use crate::views::{container_name, drawn_on};
use crate::{GENERATED_NOTICE, Output, manifest};

pub struct Ios {
    /// Swift packages the implementation imports.
    pub packages: Vec<SwiftPackage>,
}

/// The platforms this plugin packages for, as CocoaPods names them. The pod
/// builds on each, so a platform the module skips gets members that answer
/// for a missing one; only the implementation is limited to the module's own.
const PLATFORMS: &[&str] = &["ios", "tvos"];

/// `s.` for what every platform builds, or `s.ios.` and so on for each platform
/// the module implements when it skips one.
fn scopes(module: &Module) -> Vec<String> {
    let targeted: Vec<&str> = PLATFORMS
        .iter()
        .copied()
        .filter(|id| targets(module, id))
        .collect();
    if targeted.len() == PLATFORMS.len() {
        vec!["s.".into()]
    } else {
        targeted.iter().map(|id| format!("s.{id}.")).collect()
    }
}

/// Pod that holds the Swift runtime.
const RUNTIME_POD: &str = "CrosstiveRuntime";

fn podspec(module: &Module, packages: &[SwiftPackage]) -> String {
    let name = native_name(module);
    let rust = module.kind == ModuleKind::Rust;
    let mut out = String::new();
    writeln!(out, "# {GENERATED_NOTICE}").unwrap();
    out.push_str(
        "require 'json'\n\n\
         package = JSON.parse(File.read(File.join(__dir__, 'package.json')))\n\
         # CocoaPods refuses a pod with no author or homepage, so a package that leaves\n\
         # them out borrows its npm name and page. Only publishing a pod reads the source.\n\
         author = package['author']\n\
         author = author['name'] if author.is_a?(Hash)\n\
         repository = package['repository']\n\
         repository = repository['url'] if repository.is_a?(Hash)\n\n\
         # The `crosstive` package holds the C++ runtime headers. Podfile.lock has a\n\
         # checksum of this spec, so the path must not name the app's own folder.\n\
         root = Pod::Config.instance.installation_root.realpath\n\
         crosstive = Pod::Executable.execute_command('node', ['--print',\n  \
         'require(\"path\").dirname(require.resolve(\"crosstive/package.json\", {paths: [process.argv[1]]}))',\n  \
         root.to_s]).strip\n\
         crosstive = \"$(PODS_ROOT)/../#{Pathname.new(crosstive).relative_path_from(root)}\"\n\n\
         Pod::Spec.new do |s|\n",
    );
    writeln!(out, "  s.name = '{name}'").unwrap();
    out.push_str(
        "  s.version = package['version']\n  \
         s.summary = package['description']\n  \
         s.homepage = package['homepage'] || \"https://www.npmjs.com/package/#{package['name']}\"\n  \
         s.license = package['license']\n  \
         s.author = author || package['name']\n  \
         s.source = { :git => repository.to_s, :tag => \"v#{package['version']}\" }\n  \
         s.platforms = { :ios => min_ios_version_supported, :tvos => min_ios_version_supported }\n",
    );
    let glue = "'generated/{c,cpp,ios}/**/*.{h,cpp,mm}'";
    let swift = "'generated/ios/**/*.swift', 'ios/**/*.swift'";
    if rust {
        writeln!(out, "  s.source_files = {glue}").unwrap();
    } else {
        out.push_str("  s.swift_version = '5.0'\n");
        match scopes(module).as_slice() {
            [every] if every == "s." => writeln!(
                out,
                "  s.source_files = 'generated/{{c,cpp,ios}}/**/*.{{h,cpp,mm,swift}}', 'ios/**/*.swift'"
            )
            .unwrap(),
            // A platform-specific value adds to the one every platform builds.
            scopes => {
                writeln!(out, "  s.source_files = {glue}").unwrap();
                for scope in scopes {
                    writeln!(out, "  {scope}source_files = {swift}").unwrap();
                }
            }
        }
    }
    out.push_str("  s.private_header_files = 'generated/**/*.h'\n");
    if rust {
        out.push_str("  # Built by `bun run build:rust`.\n");
        for scope in scopes(module) {
            writeln!(
                out,
                "  {scope}vendored_frameworks = '{}'",
                manifest::rust_xcframework(module)
            )
            .unwrap();
        }
    }
    out.push_str(
        "  s.pod_target_xcconfig = {\n    \
         'CLANG_CXX_LANGUAGE_STANDARD' => 'c++20',\n    \
         'HEADER_SEARCH_PATHS' => \"\\\"$(PODS_TARGET_SRCROOT)/generated/c\\\" \\\"$(PODS_TARGET_SRCROOT)/generated/cpp\\\" \\\"#{crosstive}/cpp\\\"\",\n  \
         }\n",
    );
    if !rust {
        for scope in scopes(module) {
            writeln!(out, "  {scope}dependency '{RUNTIME_POD}'").unwrap();
        }
    }
    if rust && targets(module, "tvos") {
        out.push_str(
            "  # Rust has no Intel tvOS simulator target, so a simulator build leaves x86_64 out.\n  \
             s.tvos.pod_target_xcconfig = { 'EXCLUDED_ARCHS[sdk=appletvsimulator*]' => 'x86_64' }\n  \
             s.tvos.user_target_xcconfig = { 'EXCLUDED_ARCHS[sdk=appletvsimulator*]' => 'x86_64' }\n",
        );
    }
    if !packages.is_empty() {
        // React Native adds the package to the Pods project.
        let indent = if targets(module, "tvos") {
            "  "
        } else {
            out.push_str(
                "  # The Apple TV project builds this pod without its implementation.\n  \
                 unless Pod::Config.instance.podfile_path.read.include?('platform :tvos')\n",
            );
            "    "
        };
        for package in packages {
            let products: Vec<String> = package.products.iter().map(|p| format!("'{p}'")).collect();
            writeln!(
                out,
                "{indent}spm_dependency(s,\n{indent}  url: '{}',\n{indent}  requirement: {{ kind: 'upToNextMajorVersion', minimumVersion: '{}' }},\n{indent}  products: [{}])",
                package.url,
                package.version,
                products.join(", ")
            )
            .unwrap();
        }
        if indent.len() > 2 {
            out.push_str("  end\n");
        }
    }
    out.push_str("  install_modules_dependencies(s)\nend\n");
    out
}

/// `.when(platforms:)` for a dependency only some Apple platforms build, or
/// nothing when every platform builds it.
fn condition(module: &Module) -> String {
    let targeted: Vec<&str> = [("ios", ".iOS"), ("tvos", ".tvOS")]
        .iter()
        .filter(|(id, _)| targets(module, id))
        .map(|(_, swift)| *swift)
        .collect();
    if targeted.len() == PLATFORMS.len() {
        String::new()
    } else {
        format!(", condition: .when(platforms: [{}])", targeted.join(", "))
    }
}

/// The SwiftPM manifest. Swift and C++ cannot share a target, so the C++ glue
/// is one target and the Swift implementation another; they meet at the C ABI.
fn swift_package(module: &Module, packages: &[SwiftPackage]) -> String {
    let name = native_name(module);
    let apple = PLATFORMS.iter().any(|id| targets(module, id));
    let rust = module.kind == ModuleKind::Rust && apple;
    let swift = module.kind == ModuleKind::Platform && apple;
    let mut out = String::new();
    // SwiftPM reads the tools version from the first line.
    out.push_str("// swift-tools-version: 6.0\n");
    writeln!(out, "// {GENERATED_NOTICE}").unwrap();
    out.push_str(
        "import PackageDescription\n\n\
         // React Native links this package at `build/generated/autolinking/libs/<name>`\n\
         // in the app, and the paths below start there.\n\
         let package = Package(\n",
    );
    writeln!(out, "    name: \"{name}\",").unwrap();
    out.push_str("    platforms: [.iOS(\"15.1\"), .tvOS(\"15.1\")],\n");
    writeln!(
        out,
        "    products: [.library(name: \"{name}\", targets: [\"{name}\"])],"
    )
    .unwrap();
    out.push_str(
        "    dependencies: [\n        \
         .package(name: \"ReactNative\", path: \"../../../../xcframeworks\"),\n        \
         .package(name: \"React-GeneratedCode\", path: \"../../../ios\"),\n        \
         .package(name: \"CrosstiveRuntime\", path: \"../CrosstiveRuntime\"),\n",
    );
    for package in packages {
        writeln!(
            out,
            "        .package(url: \"{}\", from: \"{}\"),",
            package.url, package.version
        )
        .unwrap();
    }
    out.push_str("    ],\n    targets: [\n        .target(\n");
    writeln!(out, "            name: \"{name}\",").unwrap();
    out.push_str(
        "            dependencies: [\n                \
         .product(name: \"ReactHeaders\", package: \"ReactNative\"),\n                \
         .product(name: \"ReactNativeHeaders\", package: \"ReactNative\"),\n                \
         .product(name: \"ReactNativeDependenciesHeaders\", package: \"ReactNative\"),\n                \
         .product(name: \"ReactAppHeaders\", package: \"React-GeneratedCode\"),\n                \
         .product(name: \"CrosstiveCxx\", package: \"CrosstiveRuntime\"),\n",
    );
    let condition = condition(module);
    if rust {
        writeln!(
            out,
            "                .target(name: \"{name}Rust\"{condition}),"
        )
        .unwrap();
    }
    if swift {
        writeln!(
            out,
            "                .target(name: \"{name}Swift\"{condition}),"
        )
        .unwrap();
    }
    let source = |path: String| {
        path.strip_prefix(&format!("{}/", manifest::GENERATED_DIR))
            .expect("a generated file")
            .to_owned()
    };
    out.push_str("            ],\n");
    writeln!(out, "            path: \"{}\",", manifest::GENERATED_DIR).unwrap();
    let mut sources = vec![manifest::cpp_source(module), manifest::ios_provider(module)];
    if draws(module) {
        sources.push(manifest::ios_view(module));
    }
    let sources: Vec<String> = sources
        .into_iter()
        .map(|path| format!("\"{}\"", source(path)))
        .collect();
    writeln!(out, "            sources: [{}],", sources.join(", ")).unwrap();
    out.push_str(
        "            publicHeadersPath: \"cpp\",\n            \
         cxxSettings: [\n                \
         .headerSearchPath(\"c\"),\n                \
         // React Native's headers follow these, and its frameworks are built with them.\n                \
         .define(\"DEBUG\", .when(configuration: .debug)),\n                \
         .define(\"NDEBUG\", .when(configuration: .release)),\n            \
         ]\n        \
         ),\n",
    );
    if rust {
        out.push_str("        // Built by `bun run build:rust`.\n");
        writeln!(
            out,
            "        .binaryTarget(name: \"{name}Rust\", path: \"{}\"),",
            manifest::rust_xcframework(module)
        )
        .unwrap();
    }
    if swift {
        out.push_str("        .target(\n");
        writeln!(out, "            name: \"{name}Swift\",").unwrap();
        let runtime = ".product(name: \"CrosstiveRuntime\", package: \"CrosstiveRuntime\")";
        if packages.is_empty() {
            writeln!(out, "            dependencies: [{runtime}],").unwrap();
        } else {
            writeln!(
                out,
                "            dependencies: [\n                {runtime},"
            )
            .unwrap();
            for package in packages {
                for product in &package.products {
                    writeln!(
                        out,
                        "                .product(name: \"{product}\", package: \"{}\"{condition}),",
                        package.identity()
                    )
                    .unwrap();
                }
            }
            out.push_str("            ],\n");
        }
        out.push_str("            path: \".\",\n");
        writeln!(
            out,
            "            sources: [\"ios\", \"{}\", \"{}\"]",
            manifest::swift_types(module),
            manifest::swift_bridge(module)
        )
        .unwrap();
        out.push_str("        ),\n");
    }
    out.push_str("    ],\n");
    if swift {
        out.push_str("    swiftLanguageModes: [.v5],\n");
    }
    out.push_str("    cxxLanguageStandard: .cxx20\n)\n");
    out
}

fn provider(module: &Module) -> String {
    let name = native_name(module);
    format!(
        "// {GENERATED_NOTICE}\n\
         //\n\
         // Hands the C++ module to React Native. `codegenConfig.ios.modulesProvider`\n\
         // in package.json names this class.\n\
         #import <Foundation/Foundation.h>\n\
         #import <ReactCommon/RCTTurboModule.h>\n\n\
         #import \"{name}.h\"\n\n\
         @interface {name}Provider : NSObject <RCTModuleProvider>\n\
         @end\n\n\
         @implementation {name}Provider\n\n\
         - (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:\n    \
         (const facebook::react::ObjCTurboModule::InitParams &)params\n\
         {{\n  return std::make_shared<{name}>(params.jsInvoker);\n}}\n\n\
         @end\n"
    )
}

/// Whether an Apple platform draws a view of `module`.
fn draws(module: &Module) -> bool {
    PLATFORMS.iter().any(|id| drawn_on(module, id))
}

/// The view React Native mounts for every view of the module: it tells the
/// Swift side which view to put inside it, and when it leaves the screen.
/// `codegenConfig.ios.componentProvider` in package.json names this class.
fn component_view(module: &Module) -> String {
    let name = container_name(module);
    let prefix = prefix(module);
    let on: Vec<String> = PLATFORMS
        .iter()
        .filter(|id| drawn_on(module, id))
        .map(|id| format!("CROSSTIVE_PLATFORM_{}", id.to_ascii_uppercase()))
        .collect();
    format!(
        "// {GENERATED_NOTICE}\n\
         //\n\
         // The container of the `{module}` module's views. React Native mounts it and\n\
         // sizes it; the Swift bridge puts the view in its content view, which React Native\n\
         // clips as the `style` says. `codegenConfig.ios.componentProvider`\n\
         // in package.json names this class.\n\
         #import <React/RCTViewComponentView.h>\n\n\
         #import <crosstive/Platform.h>\n\n\
         #import \"{name}.h\"\n\n\
         // Where the module has views. Elsewhere the container stays empty.\n\
         #define CROSSTIVE_HAS_VIEWS ({condition})\n\n\
         #if CROSSTIVE_HAS_VIEWS\n\
         // Defined by the generated Swift bridge.\n\
         extern \"C\" {{\n\
         void {prefix}_view_attach(const char *type, int32_t id, void *container);\n\
         void {prefix}_view_detach(const char *type, int32_t id, void *container);\n\
         }}\n\
         #endif\n\n\
         using namespace facebook::react;\n\n\
         @interface {name}ComponentView : RCTViewComponentView\n\
         @end\n\n\
         @implementation {name}ComponentView {{\n  \
         // What the Swift bridge was last told is here; the id is 0 when nothing is.\n  \
         std::string _viewType;\n  \
         int _viewId;\n  \
         // Holds the module's view. React Native keeps it where the style's clipping applies.\n  \
         UIView *_holder;\n\
         }}\n\n\
         + (ComponentDescriptorProvider)componentDescriptorProvider\n\
         {{\n  return concreteComponentDescriptorProvider<{name}ComponentDescriptor>();\n}}\n\n\
         - (instancetype)initWithFrame:(CGRect)frame\n\
         {{\n  \
         if (self = [super initWithFrame:frame]) {{\n    \
         static const auto defaultProps = std::make_shared<const {name}Props>();\n    \
         _props = defaultProps;\n    \
         _holder = [[UIView alloc] initWithFrame:self.bounds];\n    \
         self.contentView = _holder;\n  }}\n  \
         return self;\n}}\n\n\
         - (void)updateProps:(const Props::Shared &)props oldProps:(const Props::Shared &)oldProps\n\
         {{\n  \
         const auto &next = static_cast<const {name}Props &>(*props);\n  \
         if (next.viewId != _viewId || next.viewType != _viewType) {{\n    \
         [self detach];\n    \
         _viewType = next.viewType;\n    \
         _viewId = next.viewId;\n\
         #if CROSSTIVE_HAS_VIEWS\n    \
         if (_viewId != 0) {{\n      \
         {prefix}_view_attach(_viewType.c_str(), _viewId, (__bridge void *)_holder);\n    }}\n\
         #endif\n  }}\n  \
         // React Native asks the content view whether this is an accessibility element.\n  \
         _holder.isAccessibilityElement = next.accessible;\n  \
         [super updateProps:props oldProps:oldProps];\n}}\n\n\
         // React Native reuses this view for another component.\n\
         - (void)prepareForRecycle\n\
         {{\n  [super prepareForRecycle];\n  [self detach];\n}}\n\n\
         - (void)dealloc\n\
         {{\n  [self detach];\n}}\n\n\
         - (void)detach\n\
         {{\n\
         #if CROSSTIVE_HAS_VIEWS\n  \
         if (_viewId != 0) {{\n    \
         {prefix}_view_detach(_viewType.c_str(), _viewId, (__bridge void *)_holder);\n  }}\n\
         #endif\n  \
         _viewId = 0;\n}}\n\n\
         @end\n",
        module = module.name,
        condition = on.join(" || "),
    )
}

impl Generate for Ios {
    fn id(&self) -> &'static str {
        "ios"
    }

    fn generate(&self, module: &Module) -> Vec<Output> {
        let view = draws(module).then(|| Output {
            path: manifest::ios_view(module),
            content: component_view(module),
        });
        let mut outputs = vec![
            Output {
                path: manifest::SWIFT_PACKAGE.to_owned(),
                content: swift_package(module, &self.packages),
            },
            Output {
                path: manifest::podspec(module),
                content: podspec(module, &self.packages),
            },
            Output {
                path: manifest::ios_provider(module),
                content: provider(module),
            },
        ];
        outputs.extend(view);
        outputs
    }
}
