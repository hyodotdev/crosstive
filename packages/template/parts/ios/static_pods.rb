pre_install do |installer|
  static_pods = [__STATIC_PODS__]
  installer.pod_targets.each do |pod|
    next unless static_pods.include?(pod.name)
    def pod.build_type
      Pod::BuildType.static_library
    end
  end
end

