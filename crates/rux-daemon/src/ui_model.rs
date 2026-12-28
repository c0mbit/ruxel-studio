use rux_ast::document::RuxDocument;
use rux_ast::ui_model::UiModel;
use rux_codegen::{
    generate_theme_file, CodegenError, CodegenOptions, CodegenOutput, GeneratedFile,
    PluginRegistry, TargetFramework,
};

pub struct UiModelService;

impl UiModelService {
    pub fn build_model(doc: &RuxDocument) -> UiModel {
        UiModel::from_document(doc)
    }

    pub fn generate_with_model(
        framework: TargetFramework,
        doc: &RuxDocument,
        existing_controller: Option<&str>,
        options: &CodegenOptions,
    ) -> Result<(UiModel, CodegenOutput), CodegenError> {
        let model = Self::build_model(doc);
        let registry = PluginRegistry::new();
        let output =
            registry.generate_from_model(framework, &model, doc, existing_controller, options)?;
        Ok((model, output))
    }

    pub fn generate_theme_with_model(
        framework: TargetFramework,
        doc: &RuxDocument,
    ) -> GeneratedFile {
        let model = Self::build_model(doc);
        let normalized_doc = model.to_document(doc);
        generate_theme_file(&normalized_doc, framework)
    }
}
